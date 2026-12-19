-- Schema do briefing do Atlas SRE (nome histórico `bom_dia`, mantido para não perder o histórico).
--
-- Mora no banco do pacote, junto do schema `atlas` (núcleo desde 17/12/2026; veio do pacote legado).
--
-- Princípio de separação: o que os COLETORES gravam (jira_issues, gitlab_items,
-- env_health) e o que o DIFF calcula (deltas) são fatos determinísticos; o que o
-- AGENTE grava (items, reports) é julgamento. Manter os dois em tabelas
-- distintas é o que permite reprocessar a opinião sem recoletar os fatos — e
-- comparar snapshots ao longo do ano sem que a variação do LLM contamine a série.

CREATE SCHEMA IF NOT EXISTS bom_dia;

-- Uma execução do agente.
CREATE TABLE IF NOT EXISTS bom_dia.snapshots (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind          text NOT NULL,              -- daily | weekly
  ref_date      date NOT NULL,
  started_at    timestamptz NOT NULL DEFAULT now(),
  finished_at   timestamptz,
  status        text,                       -- ok | partial | error
  -- Fontes que não deram para coletar e por quê (ex.: {"gitlab":"vpn-down"}).
  -- Existe para o painel NUNCA mostrar um briefing incompleto como se fosse
  -- completo: um resumo que some com o GitLab em silêncio é pior que um que
  -- avisa que não enxergou o GitLab hoje.
  degraded      jsonb NOT NULL DEFAULT '{}'::jsonb,
  model         text,
  session_id    text,
  cost_usd      numeric(10,4),
  tokens        jsonb,
  num_turns     int,
  duration_ms   bigint,
  error         text,
  UNIQUE (kind, ref_date)                   -- rerun no mesmo dia sobrescreve
);
CREATE INDEX IF NOT EXISTS idx_snap_started ON bom_dia.snapshots (started_at DESC);

-- Estado dos chamados NAQUELE snapshot. É a fonte do diff do dia seguinte.
CREATE TABLE IF NOT EXISTS bom_dia.jira_issues (
  snapshot_id     bigint NOT NULL REFERENCES bom_dia.snapshots(id) ON DELETE CASCADE,
  key             text NOT NULL,
  origem          text NOT NULL,            -- assigned | watcher | mentioned
  summary         text,
  status          text,
  status_category text,                     -- To Do | In Progress | Done
  priority        text,
  project         text,
  issuetype       text,
  assignee        text,
  reporter        text,
  labels          text[],
  epic_key        text,
  -- Links "is blocked by" com o status de cada bloqueador. É o que permite ao
  -- diff detectar "desbloqueou" sem perguntar ao LLM.
  blocked_by      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at      timestamptz,
  updated_at      timestamptz,
  last_comment    jsonb,                    -- {id, author, ts, snippet}
  mentioned_me    boolean NOT NULL DEFAULT false,
  url             text,
  raw             jsonb,                    -- payload cru: reprocessar sem rebuscar
  PRIMARY KEY (snapshot_id, key, origem)
);
CREATE INDEX IF NOT EXISTS idx_jira_key ON bom_dia.jira_issues (key);

-- Itens do GitLab naquele snapshot (todos + merge requests).
CREATE TABLE IF NOT EXISTS bom_dia.gitlab_items (
  snapshot_id     bigint NOT NULL REFERENCES bom_dia.snapshots(id) ON DELETE CASCADE,
  kind            text NOT NULL,            -- todo | mr
  ext_id          text NOT NULL,            -- id do todo, ou "<project_id>!<iid>"
  project_path    text,
  title           text,
  state           text,
  -- Classificação que o PRÓPRIO GitLab faz do motivo pelo qual isto é seu:
  -- assigned | mentioned | review_requested | build_failed | directly_addressed | marked
  action_name     text,
  -- Estado do OBJETO apontado pelo todo (o MR/issue), que é diferente do estado
  -- do próprio todo. Ver a migração 002 e o comentário em collectors/gitlab.ts.
  target_state    text,
  papel           text,                     -- autor | assignee | reviewer | watcher
  author          text,
  assignee        text,
  reviewers       text[],
  approved        boolean,
  has_conflicts   boolean,
  pipeline_status text,
  notes_count     int,
  last_note       jsonb,                    -- {id, author, ts, snippet}
  created_at      timestamptz,
  updated_at      timestamptz,
  url             text,
  raw             jsonb,
  PRIMARY KEY (snapshot_id, kind, ext_id)
);
CREATE INDEX IF NOT EXISTS idx_gl_ext ON bom_dia.gitlab_items (ext_id);

-- Saúde dos ambientes — v2. A tabela nasce agora para que o schema não precise
-- migrar quando o coletor do Grafana entrar.
CREATE TABLE IF NOT EXISTS bom_dia.env_health (
  snapshot_id   bigint NOT NULL REFERENCES bom_dia.snapshots(id) ON DELETE CASCADE,
  cluster       text NOT NULL,
  target        text NOT NULL,
  metric        text NOT NULL,
  value         numeric,
  threshold     numeric,
  -- `no-data` é um estado de primeira classe, não um zero: no Grafana do hub,
  -- "sem série" pode ser host não instrumentado OU coletor caído, e as duas
  -- coisas levam a ações opostas (ver runbooks/grafana-consulta.md).
  severity      text,                       -- ok | warn | crit | no-data
  detail        jsonb,
  PRIMARY KEY (snapshot_id, cluster, target, metric)
);

-- O que MUDOU vs. o snapshot anterior. Calculado em SQL/TS, nunca pelo LLM:
-- é isto que faz "desbloqueou desde ontem" ser um fato reprodutível.
CREATE TABLE IF NOT EXISTS bom_dia.deltas (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  snapshot_id   bigint NOT NULL REFERENCES bom_dia.snapshots(id) ON DELETE CASCADE,
  source        text NOT NULL,              -- jira | gitlab | grafana
  ref           text NOT NULL,              -- PROJ-123 | grupo/proj!42
  titulo        text,
  url           text,
  -- novo | removido | desbloqueou | bloqueou | status | prioridade |
  -- comentario-novo | mr-aprovada | conflito | pipeline-quebrou | atribuido | mencionado
  change        text NOT NULL,
  antes         jsonb,
  depois        jsonb,
  ts            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_deltas_snap ON bom_dia.deltas (snapshot_id, source);
CREATE INDEX IF NOT EXISTS idx_deltas_ref  ON bom_dia.deltas (ref);

-- Saída estruturada do agente: os itens acionáveis, já priorizados.
CREATE TABLE IF NOT EXISTS bom_dia.items (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  snapshot_id   bigint NOT NULL REFERENCES bom_dia.snapshots(id) ON DELETE CASCADE,
  ordem         int NOT NULL,
  source        text NOT NULL,              -- jira | gitlab | grafana
  ref           text,
  url           text,
  titulo        text NOT NULL,
  motivo        text NOT NULL,              -- por que está na lista HOJE
  prioridade    text NOT NULL,              -- alta | media | baixa
  categoria     text,                       -- desbloqueado | aguardando-voce | novo | risco | em-andamento
  esforco       text                        -- rapido | medio | longo
);
CREATE INDEX IF NOT EXISTS idx_items_snap ON bom_dia.items (snapshot_id, ordem);

-- Narrativa. Guardada separada do estado porque é o que sobrevive útil ao ano
-- inteiro: mesmo relendo um snapshot de janeiro, o markdown ainda se explica.
CREATE TABLE IF NOT EXISTS bom_dia.reports (
  snapshot_id   bigint PRIMARY KEY REFERENCES bom_dia.snapshots(id) ON DELETE CASCADE,
  kind          text NOT NULL,
  resumo        text,
  markdown      text NOT NULL,
  riscos        jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Migração 002: a coluna target_state nasceu depois das primeiras semanas de
-- histórico. Nos snapshots antigos ela fica nula; o dado equivalente continua
-- recuperável de gitlab_items.raw->'target'->>'state'.
ALTER TABLE bom_dia.gitlab_items ADD COLUMN IF NOT EXISTS target_state text;

CREATE TABLE IF NOT EXISTS bom_dia.schema_meta (
  version       int PRIMARY KEY,
  applied_at    timestamptz NOT NULL DEFAULT now()
);
INSERT INTO bom_dia.schema_meta (version) VALUES (1), (2) ON CONFLICT DO NOTHING;
