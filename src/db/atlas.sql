-- Schema do Atlas SRE (núcleo novo). O briefing herdado do Bom Dia continua em
-- `bom_dia`, com o histórico desde 25/08/2026.
--
-- Mesmo banco `plantao` (container plantao-db): entra no pg_dump das 04:00.
-- Idempotente: aplicado por src/db/migrate.ts no início de cada processo.

CREATE SCHEMA IF NOT EXISTS atlas;

-- Inventário autoritativo. Fonte: o inventário do pacote (ex.: inventário do Ansible por ambiente).
-- É o que decide se o executor pode agir num host (classe + protegido).
CREATE TABLE IF NOT EXISTS atlas.hosts (
  hostname          text PRIMARY KEY,
  ip                inet,
  ambiente          text NOT NULL CHECK (ambiente IN ('prod','staging','dev')),
  classe            text NOT NULL CHECK (classe IN ('prod','nao-prod')),
  cluster           text NOT NULL,
  papel             text,
  grupos            text[] NOT NULL DEFAULT '{}',
  procedencia       text,
  protegido         boolean NOT NULL DEFAULT false,
  protegido_motivo  text,
  -- Conferência no cluster (fase 1): o inventário diz uma coisa, o nó real pode
  -- dizer outra. Enquanto não conferido, o executor trata como prod.
  verificado_em     timestamptz,
  verificado_obs    text,
  fonte_commit      text,
  visto_em          timestamptz NOT NULL DEFAULT now(),
  ativo             boolean NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS hosts_ip_idx ON atlas.hosts (ip);
CREATE INDEX IF NOT EXISTS hosts_cluster_idx ON atlas.hosts (cluster);

CREATE TABLE IF NOT EXISTS atlas.inventory_syncs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  feito_em    timestamptz NOT NULL DEFAULT now(),
  fonte       text NOT NULL,
  commit_sha  text,
  total       int NOT NULL
);

-- ---------------------------------------------------------------------------
-- Saúde (fase 1). Um run do sensor de Prometheus a cada 15 min.
-- Fatos determinísticos: sem LLM. Retenção curta (ATLAS_HEALTH_RETENTION_DAYS).
CREATE TABLE IF NOT EXISTS atlas.health_runs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  status       text,                         -- ok | partial | error
  degraded     jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Uma medida por host+métrica (disco é por mountpoint: metric = 'disk:/var').
CREATE TABLE IF NOT EXISTS atlas.health_samples (
  run_id       bigint NOT NULL REFERENCES atlas.health_runs(id) ON DELETE CASCADE,
  datasource   text NOT NULL,
  instance     text NOT NULL,
  hostname     text,                         -- null = instance que não casou com o inventário
  metric       text NOT NULL,                -- load | mem | disk:<mount> | disk_eta:<mount>
  value        double precision,
  severity     text NOT NULL CHECK (severity IN ('ok','warn','crit','no-data')),
  PRIMARY KEY (run_id, datasource, instance, metric)
);
CREATE INDEX IF NOT EXISTS health_samples_host_idx ON atlas.health_samples (hostname, metric);

-- Coletor vivo? "Sem série" só significa "sem telemetria" se o coletor respondeu.
CREATE TABLE IF NOT EXISTS atlas.collector_status (
  run_id       bigint NOT NULL REFERENCES atlas.health_runs(id) ON DELETE CASCADE,
  datasource   text NOT NULL,
  scope        text NOT NULL,                -- job ou job@swarm_cluster
  up           int NOT NULL,
  total        int NOT NULL,
  PRIMARY KEY (run_id, datasource, scope)
);

-- Estado de workloads (K8s pelo kube-state-metrics; Swarm pelo `docker service ls`).
-- Alvo não é host, é workload: ref = namespace/nome ou serviço.
CREATE TABLE IF NOT EXISTS atlas.state_samples (
  run_id       bigint NOT NULL REFERENCES atlas.health_runs(id) ON DELETE CASCADE,
  source       text NOT NULL,                -- kube | swarm
  cluster      text NOT NULL,
  kind         text NOT NULL,                -- deployment | statefulset | crashloop | node | service
  ref          text NOT NULL,
  value        double precision,
  severity     text NOT NULL CHECK (severity IN ('ok','warn','crit','no-data')),
  detail       jsonb,
  PRIMARY KEY (run_id, source, cluster, kind, ref)
);
ALTER TABLE atlas.health_runs ADD COLUMN IF NOT EXISTS sensor text NOT NULL DEFAULT 'prometheus';

-- Certificados TLS (borda e tooling). Um registro por checagem.
CREATE TABLE IF NOT EXISTS atlas.cert_checks (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id       bigint REFERENCES atlas.health_runs(id) ON DELETE CASCADE,
  checked_at   timestamptz NOT NULL DEFAULT now(),
  target       text NOT NULL,                -- host:porta
  servername   text NOT NULL,
  not_after    timestamptz,
  dias         double precision,
  subject      text,
  issuer       text,
  confiavel    boolean,                      -- cadeia validada contra o trust do Node + CA interna
  erro         text,
  severity     text NOT NULL CHECK (severity IN ('ok','warn','crit','no-data'))
);
CREATE INDEX IF NOT EXISTS cert_checks_target_idx ON atlas.cert_checks (target, checked_at DESC);

-- Findings: o detector transforma amostras não-ok em itens com identidade estável.
-- fingerprint estável = um problema vira UM finding, por mais rodadas que dure.
CREATE TABLE IF NOT EXISTS atlas.findings (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fingerprint    text NOT NULL,
  source         text NOT NULL,              -- prometheus | kube | swarm | certs | coletor
  status         text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','resolvido')),
  severity       text NOT NULL,
  pior_severity  text NOT NULL,
  hostname       text,
  cluster        text,
  classe         text,                       -- prod | nao-prod | protegido (do inventário; desconhecido = prod)
  familia        text,                       -- disco | memoria | load | workload | cert | coletor
  titulo         text NOT NULL,
  valor          double precision,
  evidencia      jsonb,
  historico      jsonb,                      -- chamados anteriores do host+família (plantão + Obsidian)
  first_seen     timestamptz NOT NULL DEFAULT now(),
  last_seen      timestamptz NOT NULL DEFAULT now(),
  resolved_at    timestamptz,
  ocorrencias    int NOT NULL DEFAULT 1,
  faltas         int NOT NULL DEFAULT 0,     -- rodadas seguidas sem aparecer (resolve com 2)
  notificado_sev text
);
CREATE UNIQUE INDEX IF NOT EXISTS findings_aberto_uniq ON atlas.findings (fingerprint) WHERE status = 'aberto';
CREATE INDEX IF NOT EXISTS findings_status_idx ON atlas.findings (status, severity);

-- ---------------------------------------------------------------------------
-- Investigador (fase 2). Um CASO é a unidade investigada: os findings de um host,
-- os workloads de um cluster, um certificado, ou um chamado novo. Um PACOTE é o
-- resultado de uma investigação (julgamento do LLM, separado dos fatos).
CREATE TABLE IF NOT EXISTS atlas.casos (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chave         text NOT NULL UNIQUE,         -- host:web-01 | kube:k8s-prod | chamado:OPS-123 | cert:... 
  tipo          text NOT NULL,                -- finding | chamado
  titulo        text NOT NULL,
  severity      text NOT NULL,
  classe        text NOT NULL,                -- prod | nao-prod | protegido
  hostname      text,
  cluster       text,
  chave_chamado text,
  fingerprints  text[] NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','fechado')),
  pedido_manual timestamptz,                  -- "investigar de novo" pelo painel
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS atlas.pacotes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  caso_id       bigint NOT NULL REFERENCES atlas.casos(id) ON DELETE CASCADE,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  gatilho       text NOT NULL,                -- novo | escalou | mudou | manual
  severity      text NOT NULL,                -- do caso no momento da investigação
  fingerprints  text[] NOT NULL DEFAULT '{}',
  status        text NOT NULL,                -- ok | erro
  erro          text,
  pacote        jsonb,
  modelo        text,
  custo_usd     numeric(10,4),
  turnos        int,
  duracao_ms    int,
  nota_obsidian text
);
CREATE INDEX IF NOT EXISTS pacotes_caso_idx ON atlas.pacotes (caso_id, criado_em DESC);

-- ---------------------------------------------------------------------------
-- Frentes e cobranças (fase 3). Um run = coleta determinística (dados) + síntese do LLM.
CREATE TABLE IF NOT EXISTS atlas.frentes_runs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  status      text NOT NULL,                 -- ok | parcial (sem síntese) | erro
  erro        text,
  dados       jsonb NOT NULL,                -- frentes + cobranças (fato)
  sintese     jsonb,                         -- estado, próximo passo, rascunhos (julgamento)
  modelo      text,
  custo_usd   numeric(10,4),
  turnos      int
);

-- ---------------------------------------------------------------------------
-- Chat lateral (fase 4). Uma conversa = uma sessão do Agent SDK (session_id
-- permite continuar no terminal com `claude --resume`).
CREATE TABLE IF NOT EXISTS atlas.conversas (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id    text,
  contexto_tipo text,                          -- caso | frente | cobranca | geral
  contexto_ref  text,
  titulo        text NOT NULL,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  custo_usd     numeric(10,4) NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS atlas.mensagens (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversa_id  bigint NOT NULL REFERENCES atlas.conversas(id) ON DELETE CASCADE,
  papel        text NOT NULL,                 -- operador | atlas | ferramenta | erro (CHECK abaixo)
  texto        text NOT NULL,
  criado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mensagens_conversa_idx ON atlas.mensagens (conversa_id, id);

-- ---------------------------------------------------------------------------
-- Executor não-prod (fase 5). Começa em modo SOMBRA: registra o que faria e o
-- o operador avalia ("faria isso" / "não faria"). Modo real só com três chaves.
CREATE TABLE IF NOT EXISTS atlas.acoes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  finding_id    bigint REFERENCES atlas.findings(id) ON DELETE SET NULL,
  acao          text NOT NULL,
  modo          text NOT NULL CHECK (modo IN ('sombra','real')),
  status        text NOT NULL CHECK (status IN ('proposta','bloqueada','executada','falhou')),
  motivo        text,                        -- por que bloqueou / por que falhou
  host          text,                        -- onde rodaria (host ou manager)
  cluster       text,
  alvo_ref      text,                        -- serviço ou mountpoint
  titulo        text NOT NULL,
  comandos      jsonb NOT NULL,
  antes         text,
  depois        text,
  avaliacao     text CHECK (avaliacao IN ('concordo','discordo')),
  avaliacao_obs text,
  avaliado_em   timestamptz
);
CREATE INDEX IF NOT EXISTS acoes_finding_idx ON atlas.acoes (finding_id, acao);
CREATE INDEX IF NOT EXISTS acoes_criado_idx ON atlas.acoes (criado_em DESC);

-- ---------------------------------------------------------------------------
-- v2: orquestração (atlas-core). Missão = tarefa despachada a um agente ou time,
-- rodando num motor (Claude Agent SDK ou motor próprio multi-provedor).
CREATE TABLE IF NOT EXISTS atlas.missoes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criada_em     timestamptz NOT NULL DEFAULT now(),
  iniciada_em   timestamptz,
  terminada_em  timestamptz,
  estado        text NOT NULL DEFAULT 'fila'
                CHECK (estado IN ('fila','rodando','aguardando','concluida','falhou','cancelada')),
  titulo        text NOT NULL,
  pedido        text NOT NULL,                 -- o texto que o operador escreveu
  agente        text NOT NULL,                 -- id do papel ou do time
  motor         text NOT NULL,                 -- claude | proprio
  modelo        text,
  autonomia     text NOT NULL DEFAULT 'leitura' CHECK (autonomia IN ('leitura','propoe','executa-nao-prod')),
  contexto_tipo text,
  contexto_ref  text,
  origem        text NOT NULL DEFAULT 'operador', -- operador | investigador | frentes | chat | ...
  sessao        text,                          -- id para retomar no terminal, quando o motor suporta
  resultado     text,
  erro          text,
  custo_usd     numeric(10,4) NOT NULL DEFAULT 0,
  teto_usd      numeric(10,4) NOT NULL DEFAULT 3,
  turnos        int
);
CREATE INDEX IF NOT EXISTS missoes_estado_idx ON atlas.missoes (estado, criada_em DESC);

-- Transmissão: tudo o que acontece numa missão, em ordem.
CREATE TABLE IF NOT EXISTS atlas.eventos (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  missao_id  bigint NOT NULL REFERENCES atlas.missoes(id) ON DELETE CASCADE,
  em         timestamptz NOT NULL DEFAULT now(),
  tipo       text NOT NULL,       -- texto | ferramenta | resultado | subagente | aprovacao | intervencao | estado | custo | erro
  agente     text,                -- quem (o líder ou o subagente)
  dados      jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS eventos_missao_idx ON atlas.eventos (missao_id, id);

-- Portão: pedidos de aprovação de ações. O atlas-mcp pede, o operador decide na ponte.
CREATE TABLE IF NOT EXISTS atlas.aprovacoes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  missao_id   bigint REFERENCES atlas.missoes(id) ON DELETE CASCADE,
  pedida_em   timestamptz NOT NULL DEFAULT now(),
  ferramenta  text NOT NULL,
  resumo      text NOT NULL,      -- o que vai acontecer, em português
  comando     text,
  host        text,
  classe      text,               -- prod | nao-prod | protegido (do inventário; desconhecido = prod)
  categoria   text,               -- do classificador
  estado      text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente','aprovada','negada','expirada')),
  decidida_em timestamptz,
  observacao  text
);
CREATE INDEX IF NOT EXISTS aprovacoes_estado_idx ON atlas.aprovacoes (estado, pedida_em DESC);
-- Entrada única (plano 4A): a conta que decidiu / que agiu. Vazia no histórico antigo e fora da entrada.
ALTER TABLE atlas.aprovacoes ADD COLUMN IF NOT EXISTS conta text;
-- Harness nativo (plano 6A): "permitir sempre neste pacote" e as regras que o harness sugeriu.
ALTER TABLE atlas.aprovacoes ADD COLUMN IF NOT EXISTS sempre boolean NOT NULL DEFAULT false;
ALTER TABLE atlas.aprovacoes ADD COLUMN IF NOT EXISTS sugestoes jsonb;
ALTER TABLE atlas.eventos ADD COLUMN IF NOT EXISTS conta text;

-- Todo evento novo é anunciado no canal atlas_eventos: o atlas-core escuta (LISTEN)
-- e repassa ao painel por SSE, venha o evento do próprio core, do atlas-mcp ou de outro processo.
CREATE OR REPLACE FUNCTION atlas.notificar_evento() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('atlas_eventos', json_build_object('id', NEW.id, 'missao_id', NEW.missao_id, 'tipo', NEW.tipo)::text);
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS eventos_notificar ON atlas.eventos;
CREATE TRIGGER eventos_notificar AFTER INSERT ON atlas.eventos FOR EACH ROW EXECUTE FUNCTION atlas.notificar_evento();

-- Estação Configuração (17/11/2026) ------------------------------------------------
-- Relatório da junção das fontes do inventário (só no kubectl, só no ssh, divergências).
ALTER TABLE atlas.inventory_syncs ADD COLUMN IF NOT EXISTS relatorio jsonb;

-- Toda mudança feita pela Configuração: o que, quando, o diff e o backup para desfazer.
CREATE TABLE IF NOT EXISTS atlas.config_mudancas (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em    timestamptz NOT NULL DEFAULT now(),
  alvo         text NOT NULL,              -- ssh | kube | inventario | atlas | agenda
  resumo       text NOT NULL,              -- "cadastrar web-09 em swarm-prod"
  operacao     jsonb NOT NULL,
  diff         text,                       -- linhas -/+ (fica só no banco local)
  backup       text,                       -- caminho do arquivo anterior
  conferencia  jsonb,                      -- resultado do ssh -G
  desfeita_em  timestamptz,
  desfaz       bigint REFERENCES atlas.config_mudancas(id),
  versao_depois text                       -- hash do arquivo depois da mudança (desfazer só a última)
);
CREATE INDEX IF NOT EXISTS idx_config_mudancas_data ON atlas.config_mudancas (criado_em DESC);
ALTER TABLE atlas.config_mudancas ADD COLUMN IF NOT EXISTS versao_depois text;

-- Anexos das missões (17/11/2026): prints, planilhas, PDF e texto. Arquivo em state/anexos/<id>.<ext>.
CREATE TABLE IF NOT EXISTS atlas.anexos (
  id            uuid PRIMARY KEY,
  missao_id     bigint REFERENCES atlas.missoes(id) ON DELETE CASCADE,
  fase          text CHECK (fase IN ('pedido','intervencao')),
  nome          text NOT NULL,
  tipo          text NOT NULL,              -- mime
  categoria     text NOT NULL,              -- imagem | pdf | planilha | texto
  ext           text NOT NULL,
  bytes         bigint NOT NULL,
  sha256        text NOT NULL,
  texto         text,                       -- planilha em CSV por aba, texto, ou texto do PDF
  resumo        text,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  vinculado_em  timestamptz
);
CREATE INDEX IF NOT EXISTS anexos_missao ON atlas.anexos (missao_id, criado_em);

-- Escritas feitas por missão fora dos hosts (GitLab, GitOps, Vault...), depois da aprovação do
-- operador no portão (17/11/2026). Base da "entrega" da missão e da auditoria.
CREATE TABLE IF NOT EXISTS atlas.execucoes (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  missao_id    bigint REFERENCES atlas.missoes(id) ON DELETE CASCADE,
  aprovacao_id bigint REFERENCES atlas.aprovacoes(id) ON DELETE SET NULL,
  em           timestamptz NOT NULL DEFAULT now(),
  ferramenta   text NOT NULL,
  entrega      text NOT NULL,
  alvo         text NOT NULL,
  chamadas     text[] NOT NULL DEFAULT '{}',
  ok           boolean NOT NULL,
  mensagem     text,
  url          text
);
CREATE INDEX IF NOT EXISTS execucoes_missao ON atlas.execucoes (missao_id, em);
ALTER TABLE atlas.missoes ADD COLUMN IF NOT EXISTS entrega jsonb;

-- Planejar primeiro e raciocínio por missão (18/11/2026).
ALTER TABLE atlas.missoes ADD COLUMN IF NOT EXISTS fase text;      -- null | plano | plano-pronto | execucao | plano-recusado
ALTER TABLE atlas.missoes ADD COLUMN IF NOT EXISTS esforco text;   -- low | medium | high | max (effort do SDK)
-- Cópia de trabalho do agente que escreve código (plano 10): a pasta (git worktree) e o branch dela.
ALTER TABLE atlas.missoes ADD COLUMN IF NOT EXISTS pasta_trabalho text;
ALTER TABLE atlas.missoes ADD COLUMN IF NOT EXISTS ramo text;

-- Esteira (18/11/2026): squads apoiadas, origens (grupo GitLab / org GitHub) e repositórios com papel.
-- Sem token aqui: "provedor" é só o id da instância que o pacote declara (ex.: gitlab-interno).
CREATE TABLE IF NOT EXISTS atlas.squads (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome       text NOT NULL UNIQUE,
  descricao  text,
  ativo      boolean NOT NULL DEFAULT true,
  criado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS atlas.squad_origens (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  squad_id          bigint NOT NULL REFERENCES atlas.squads(id) ON DELETE CASCADE,
  provedor          text NOT NULL,
  tipo              text NOT NULL CHECK (tipo IN ('grupo','org')),
  caminho           text NOT NULL,
  externo_id        text,
  incluir_subgrupos boolean NOT NULL DEFAULT true,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provedor, caminho)
);
CREATE TABLE IF NOT EXISTS atlas.repositorios (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provedor    text NOT NULL,
  caminho     text NOT NULL,
  externo_id  text,
  papel       text NOT NULL CHECK (papel IN ('configuracao','provisionamento','gitops','outro')),
  descricao   text,
  ramo_padrao text,
  url         text,
  vigiar      boolean NOT NULL DEFAULT true,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provedor, caminho)
);

-- Vigia de pipelines (18/11/2026): projetos das origens (cache), cursor por projeto e falhas por job.
CREATE TABLE IF NOT EXISTS atlas.esteira_projetos (
  provedor     text NOT NULL,
  projeto_id   text NOT NULL,
  caminho      text NOT NULL,
  url          text,
  squad_id     bigint REFERENCES atlas.squads(id) ON DELETE CASCADE,
  repositorio_id bigint REFERENCES atlas.repositorios(id) ON DELETE CASCADE,
  atividade_em timestamptz,
  listado_em   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provedor, projeto_id)
);
CREATE TABLE IF NOT EXISTS atlas.esteira_cursores (
  provedor   text NOT NULL,
  projeto_id text NOT NULL,
  visto_ate  timestamptz NOT NULL,
  lido_em    timestamptz NOT NULL DEFAULT now(),
  erro       text,
  PRIMARY KEY (provedor, projeto_id)
);
CREATE TABLE IF NOT EXISTS atlas.esteira_falhas (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provedor        text NOT NULL,
  projeto_id      text NOT NULL,
  projeto_caminho text NOT NULL,
  squad_id        bigint REFERENCES atlas.squads(id) ON DELETE SET NULL,
  repositorio_id  bigint REFERENCES atlas.repositorios(id) ON DELETE SET NULL,
  pipeline_id     text NOT NULL,
  pipeline_url    text,
  ref             text,
  sha             text,
  origem_pipeline text,                   -- push | merge_request_event | schedule | web...
  disparado_por   text,                   -- login, nunca e-mail
  job_id          text NOT NULL DEFAULT '',   -- '' = falha do pipeline sem job (ex.: yaml)
  job_nome        text,
  job_url         text,
  stage           text,
  runner          text,
  failure_reason  text,
  linha_erro      text,
  assinatura      text NOT NULL,
  assinatura_hash text NOT NULL,
  classe          text NOT NULL CHECK (classe IN ('infra','aplicacao','indefinida')),
  regra           text,
  dica            text,
  trecho          text,                   -- fim do log, já sem segredo, até 8 KB
  status          text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta','resolvida','ignorada')),
  falhou_em       timestamptz NOT NULL,
  resolvida_em    timestamptz,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provedor, projeto_id, pipeline_id, job_id)
);
CREATE INDEX IF NOT EXISTS esteira_falhas_abertas ON atlas.esteira_falhas (status, falhou_em DESC);
CREATE INDEX IF NOT EXISTS esteira_falhas_assinatura ON atlas.esteira_falhas (provedor, projeto_id, job_nome, assinatura_hash);

-- Análise por IA das falhas (18/11/2026): uma por (projeto, job, assinatura); a repetição reaproveita.
CREATE TABLE IF NOT EXISTS atlas.esteira_analises (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chave_dedup   text NOT NULL UNIQUE,
  classe        text NOT NULL CHECK (classe IN ('infra','aplicacao','indefinida')),
  causa         text NOT NULL,
  correcao      text NOT NULL,
  mensagem      text,                 -- texto para quem disparou (falha de aplicação)
  repo_sugerido text,                 -- caminho do repositório do operador onde mora a correção
  confianca     text,
  origem        text NOT NULL CHECK (origem IN ('auto','botao')),
  modelo        text,
  custo_usd     numeric(10,4) NOT NULL DEFAULT 0,
  falha_exemplo bigint,
  criada_em     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE atlas.esteira_falhas ADD COLUMN IF NOT EXISTS analise_id bigint REFERENCES atlas.esteira_analises(id) ON DELETE SET NULL;


-- Comentários postados num chamado pela tela (núcleo; veio do pacote legado em 17/12/2026): só depois
-- do clique do operador, só em chamado dele, com a conta dele. Um por missão de follow-up.
CREATE TABLE IF NOT EXISTS atlas.comentarios_postados (
  id            bigserial PRIMARY KEY,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  chave         text NOT NULL,
  missao_id     bigint,
  texto         text NOT NULL,
  comentario_id text,
  mencoes       jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS comentarios_postados_missao ON atlas.comentarios_postados (missao_id) WHERE missao_id IS NOT NULL;

-- Encaminhamentos de chamado a outro time (núcleo; veio do pacote legado em 17/12/2026). O agente só
-- propõe; o operador aprova na tela Encaminhamentos e só então o núcleo transfere no sistema de chamados.
CREATE TABLE IF NOT EXISTS atlas.encaminhamentos (
  id            bigserial PRIMARY KEY,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  chave         text NOT NULL,
  resumo        text,
  host          text,
  time_atual    text,
  time_id       text NOT NULL,
  time_nome     text NOT NULL,
  motivo        text NOT NULL,
  comentario    text NOT NULL,
  origem        text,
  status        text NOT NULL DEFAULT 'pendente',
  decidido_em   timestamptz,
  observacao    text,
  resultado     jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS encaminhamentos_um_aberto
  ON atlas.encaminhamentos (chave) WHERE status IN ('pendente','executando','erro');
CREATE INDEX IF NOT EXISTS encaminhamentos_status ON atlas.encaminhamentos (status, id DESC);

-- Alertas do Grafana (núcleo; veio do pacote legado em 17/12/2026): um grupo por regra + cluster,
-- gravado pela leitura do atlas-core; o que sumiu vira resolvido. chamado_* = o "abrir chamado" da tela.
CREATE TABLE IF NOT EXISTS atlas.alertas_grafana (
  chave         text PRIMARY KEY,
  dados         jsonb NOT NULL,
  severidade    text NOT NULL,
  ambiente      text,
  cluster       text,
  desde         timestamptz NOT NULL,
  status        text NOT NULL DEFAULT 'disparando' CHECK (status IN ('disparando','resolvido')),
  primeira_vez  timestamptz NOT NULL DEFAULT now(),
  ultima_vez    timestamptz NOT NULL DEFAULT now(),
  resolvido_em  timestamptz,
  chamado_key   text,
  chamado_em    timestamptz
);
CREATE INDEX IF NOT EXISTS alertas_grafana_status ON atlas.alertas_grafana (status, severidade);

-- Última leitura dos alertas do Grafana (uma linha): a tela distingue "sem alertas" de "leitura quebrada".
CREATE TABLE IF NOT EXISTS atlas.alertas_grafana_leitura (
  id         int PRIMARY KEY CHECK (id = 1),
  em         timestamptz NOT NULL,
  ok         boolean NOT NULL,
  erro       text,
  ultima_ok  timestamptz
);

-- Nota do diário de cada missão (núcleo; veio do pacote legado em 17/12/2026): re-concluir reescreve a mesma nota.
CREATE TABLE IF NOT EXISTS atlas.notas_obsidian (
  missao_id     bigint PRIMARY KEY,
  caminho       text NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Operador neutro (plano 4B): ação humana é gravada como 'operador'; quem agiu fica em eventos.conta e
-- aprovacoes.conta, e a tela mostra a conta ou o operador da configuração. Converte o histórico que
-- tinha um nome fixo (o valor antigo vai montado em pedaços: o código não carrega nome de pessoa). Idempotente: depois da primeira vez, os UPDATE não acham linha.
ALTER TABLE atlas.mensagens DROP CONSTRAINT IF EXISTS mensagens_papel_check;
UPDATE atlas.mensagens SET papel='operador' WHERE papel='fel'||'ipe';
ALTER TABLE atlas.mensagens ADD CONSTRAINT mensagens_papel_check CHECK (papel IN ('operador','atlas','ferramenta','erro'));
ALTER TABLE atlas.missoes ALTER COLUMN origem SET DEFAULT 'operador';
UPDATE atlas.missoes SET origem='operador' WHERE origem='fel'||'ipe';
UPDATE atlas.eventos SET dados = jsonb_set(dados, '{estado}', to_jsonb(regexp_replace(dados->>'estado', '-pelo-[a-z]+$', '')))
 WHERE tipo='aprovacao' AND dados->>'estado' LIKE '%-pelo-%';
UPDATE atlas.eventos SET agente='operador' WHERE agente='fel'||'ipe';

-- Cartões de iniciativa (plano 5B): "agora não" esconde a sugestão por um tempo.
CREATE TABLE IF NOT EXISTS atlas.iniciativas_dispensadas (
  chave  text PRIMARY KEY,
  ate    timestamptz NOT NULL,
  conta  text
);

-- ---------------------------------------------------------------------------
-- Modos da missão: a trava da criação da tabela só conhecia os três primeiros, e o banco recusava a missão nos
-- outros modos que a tela oferece. A lista segue AUTONOMIAS (src/core/autonomia.ts); um teste compara as duas.
ALTER TABLE atlas.missoes DROP CONSTRAINT IF EXISTS missoes_autonomia_check;
ALTER TABLE atlas.missoes ADD CONSTRAINT missoes_autonomia_check CHECK (autonomia IN ('leitura','plano','propoe','auto-nao-prod','aceita-edicoes','auto','livre','executa-nao-prod'));

-- ---------------------------------------------------------------------------
-- Pedido de missão entre pacotes (src/core/pedidos.ts). Na origem, o cartão guarda o pedido exato que a pessoa
-- aprovou; no destino, a chave (<pacote de origem>:<aprovação>) impede abrir a mesma missão duas vezes.
ALTER TABLE atlas.aprovacoes ADD COLUMN IF NOT EXISTS pedido jsonb;
ALTER TABLE atlas.missoes ADD COLUMN IF NOT EXISTS pedido_chave text;
CREATE UNIQUE INDEX IF NOT EXISTS missoes_pedido_chave_idx ON atlas.missoes (pedido_chave);

-- ---------------------------------------------------------------------------
-- Pedidos do terminal (src/core/pedidos-banco.ts): abrir uma missão ou mandar uma mensagem, pedido pela LLM do
-- terminal com a conta da pessoa. O cartão fica neste pacote; aprovado, o próprio core abre ou entrega. O cartão
-- sobrevive ao reinício do core e expira em 24 horas.
CREATE TABLE IF NOT EXISTS atlas.pedidos (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  tipo          text NOT NULL CHECK (tipo IN ('abrir','mensagem')),
  origem        jsonb NOT NULL,
  conta_pediu   text NOT NULL,
  conta_aprovou text,
  aprovacao_id  bigint UNIQUE REFERENCES atlas.aprovacoes(id) ON DELETE SET NULL,
  missao_alvo   bigint REFERENCES atlas.missoes(id) ON DELETE SET NULL,
  missao_id     bigint REFERENCES atlas.missoes(id) ON DELETE SET NULL,
  cartao        jsonb NOT NULL,
  estado        text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente','assumido','aberta','entregue','negada','expirada','falhou')),
  motivo        text,
  concluido_em  timestamptz
);
CREATE INDEX IF NOT EXISTS pedidos_estado_idx ON atlas.pedidos (estado);

-- Trilha do terminal: cada chamada do programa atlas a este pacote, inclusive leitura, com a conta e o terminal.
CREATE TABLE IF NOT EXISTS atlas.trilha_terminal (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  em         timestamptz NOT NULL DEFAULT now(),
  conta      text NOT NULL,
  terminal   text NOT NULL,
  ferramenta text NOT NULL,
  entrada    jsonb,
  resumo     text NOT NULL,
  erro       boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS trilha_terminal_em_idx ON atlas.trilha_terminal (em DESC);

-- O registro de onde veio o pedido entra uma vez por missão (src/core/pedidos-banco.ts, anotarRecebido). Antes do
-- índice, some com uma repetição que uma entrega simultânea possa ter deixado.
DELETE FROM atlas.eventos e USING atlas.eventos f
 WHERE e.tipo='pedido' AND f.tipo='pedido' AND e.missao_id=f.missao_id AND e.id > f.id
   AND e.dados->>'sentido'='recebido' AND f.dados->>'sentido'='recebido';
CREATE UNIQUE INDEX IF NOT EXISTS eventos_pedido_recebido_idx ON atlas.eventos (missao_id) WHERE tipo='pedido' AND dados->>'sentido'='recebido';
DELETE FROM atlas.eventos e USING atlas.eventos f
 WHERE e.tipo='pedido' AND f.tipo='pedido' AND e.missao_id=f.missao_id AND e.id > f.id
   AND e.dados->>'sentido'='enviado' AND f.dados->>'sentido'='enviado' AND e.dados->>'aprovacao' = f.dados->>'aprovacao';
CREATE UNIQUE INDEX IF NOT EXISTS eventos_pedido_enviado_idx ON atlas.eventos (missao_id, (dados->>'aprovacao')) WHERE tipo='pedido' AND dados->>'sentido'='enviado';

-- ---------------------------------------------------------------------------
-- Mensageiro (issue #15; src/core/mensageiro-banco.ts). At the origin, the requests this package sent, waiting to be
-- delivered (estado 'aprovado') and then tracked until the reply. At the destination, the requests it received, from
-- the opening card to the reply card. The entrada reads each row in the core that calls it; nothing is trusted from a body.
CREATE TABLE IF NOT EXISTS atlas.mensageiro_enviados (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chave          uuid NOT NULL UNIQUE,
  pai            uuid,
  missao_id      bigint REFERENCES atlas.missoes(id) ON DELETE SET NULL,
  aprovacao_id   bigint UNIQUE REFERENCES atlas.aprovacoes(id) ON DELETE SET NULL,
  destino        text NOT NULL,
  destino_nome   text NOT NULL,
  texto          text NOT NULL,
  motivo         text,
  conta          text,
  estado         text NOT NULL DEFAULT 'aprovado' CHECK (estado IN ('aprovado','enviado','aberto','negado','expirado','respondido','resposta_negada','nao_entregue')),
  resposta       text,
  motivo_retorno text,
  aprovou_destino text,
  aprovacao_continuar_id bigint REFERENCES atlas.aprovacoes(id) ON DELETE SET NULL,
  tentativas     int NOT NULL DEFAULT 0,
  proxima_em     timestamptz NOT NULL DEFAULT now(),
  criado_em      timestamptz NOT NULL DEFAULT now(),
  atualizado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mensageiro_enviados_missao_idx ON atlas.mensageiro_enviados (missao_id);
CREATE TABLE IF NOT EXISTS atlas.mensageiro_recebidos (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chave            uuid NOT NULL UNIQUE,
  pai              uuid,
  origem           jsonb NOT NULL,
  aprovou_origem   text NOT NULL,
  texto            text NOT NULL,
  motivo           text,
  agente_sugerido  text,
  aprovacao_id     bigint UNIQUE REFERENCES atlas.aprovacoes(id) ON DELETE SET NULL,
  missao_id        bigint REFERENCES atlas.missoes(id) ON DELETE SET NULL,
  estado           text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente','aberto','negado','expirado','respondendo','respondido','resposta_negada')),
  resposta_agente  text,
  resposta_enviada text,
  aprovacao_resposta_id bigint REFERENCES atlas.aprovacoes(id) ON DELETE SET NULL,
  motivo_retorno   text,
  conta_decidiu    text,
  aviso_pendente   boolean NOT NULL DEFAULT false,
  aviso_tentativas int NOT NULL DEFAULT 0,
  aviso_proxima_em timestamptz NOT NULL DEFAULT now(),
  criado_em        timestamptz NOT NULL DEFAULT now(),
  atualizado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mensageiro_recebidos_missao_idx ON atlas.mensageiro_recebidos (missao_id);
-- Calls and decisions without a mission (terminal, Mensageiro) share one trail table; tipo says which.
ALTER TABLE atlas.trilha_terminal ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'terminal';
-- The reply reached the origin mission (as a message, or as card 4): a crash before that is resumed at the next round.
ALTER TABLE atlas.mensageiro_enviados ADD COLUMN IF NOT EXISTS resposta_entregue boolean NOT NULL DEFAULT false;
