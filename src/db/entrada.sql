-- Entrada única do Atlas: contas, sessões e eventos de acesso. Banco próprio (atlas_entrada);
-- os bancos dos pacotes não sabem de contas. Idempotente: aplicado a cada partida da entrada.
CREATE SCHEMA IF NOT EXISTS entrada;

CREATE TABLE IF NOT EXISTS entrada.contas (
  nome       text PRIMARY KEY CHECK (nome ~ '^[a-z][a-z0-9._-]{1,39}$'),
  hash       text NOT NULL,                       -- scrypt$N$r$p$sal$chave
  papel      text NOT NULL CHECK (papel IN ('admin','operador')),
  pacotes    text[] NOT NULL DEFAULT '{}',        -- ids que a conta vê (o admin vê todos)
  criada_em  timestamptz NOT NULL DEFAULT now(),
  ativa      boolean NOT NULL DEFAULT true
);

-- Só o SHA-256 do identificador da sessão; o identificador em claro fica só no cookie.
CREATE TABLE IF NOT EXISTS entrada.sessoes (
  hash       bytea PRIMARY KEY,
  conta      text NOT NULL REFERENCES entrada.contas(nome) ON DELETE CASCADE ON UPDATE CASCADE,
  criada_em  timestamptz NOT NULL DEFAULT now(),
  visto_em   timestamptz NOT NULL DEFAULT now(),
  expira_em  timestamptz NOT NULL,
  longa      boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS sessoes_conta_idx ON entrada.sessoes (conta);

CREATE TABLE IF NOT EXISTS entrada.eventos (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  em     timestamptz NOT NULL DEFAULT now(),
  tipo   text NOT NULL,          -- login | login-falhou | login-bloqueado | sair | conta-criada | conta-alterada | primeiro-admin
  conta  text,
  ip     text,
  dados  jsonb NOT NULL DEFAULT '{}'
);

-- Uma linha só, gravada junto com o primeiro admin: o primeiro acesso acontece uma vez.
CREATE TABLE IF NOT EXISTS entrada.instalacao (
  unica  boolean PRIMARY KEY DEFAULT true CHECK (unica),
  em     timestamptz NOT NULL DEFAULT now()
);

-- A Ponte de cada pessoa (plano 9A): o papel de trabalho e a lista de painéis, em ordem.
CREATE TABLE IF NOT EXISTS entrada.preferencias (
  conta         text PRIMARY KEY REFERENCES entrada.contas(nome) ON DELETE CASCADE ON UPDATE CASCADE,
  funcao        text,
  ponte         jsonb,
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
-- O papel e a Ponte de cada pacote: { "<id>": { "funcao": "dev", "ponte": [...] } }; sem o pacote, vale o geral.
ALTER TABLE entrada.preferencias ADD COLUMN IF NOT EXISTS pacotes jsonb NOT NULL DEFAULT '{}'::jsonb;
-- O tema que a conta escolheu (plano 12): um id de tema, o mesmo em todos os pacotes; NULL = o padrão da instalação.
ALTER TABLE entrada.preferencias ADD COLUMN IF NOT EXISTS tema text CHECK (tema IS NULL OR (length(tema) <= 40 AND tema ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));

-- Terminais conectados (a LLM do terminal opera o Atlas com a conta da pessoa): só o SHA-256 da chave.
-- A chave vale até ser revogada ou ficar 90 dias sem uso; trocar a senha ou desativar a conta revoga todas.
CREATE TABLE IF NOT EXISTS entrada.terminais (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hash        bytea NOT NULL UNIQUE,
  conta       text NOT NULL REFERENCES entrada.contas(nome) ON DELETE CASCADE ON UPDATE CASCADE,
  nome        text NOT NULL,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  usado_em    timestamptz NOT NULL DEFAULT now(),
  revogado_em timestamptz
);
CREATE INDEX IF NOT EXISTS terminais_conta_idx ON entrada.terminais (conta);

-- Conectar: o programa pede um código, a pessoa digita o código na tela já logada, e o programa troca o
-- segredo de troca pela chave, uma vez só. Vale 10 minutos.
CREATE TABLE IF NOT EXISTS entrada.conexoes (
  codigo        text PRIMARY KEY,
  troca_hash    bytea NOT NULL UNIQUE,
  nome          text NOT NULL,
  ip            text,
  criada_em     timestamptz NOT NULL DEFAULT now(),
  expira_em     timestamptz NOT NULL,
  conta         text REFERENCES entrada.contas(nome) ON DELETE CASCADE ON UPDATE CASCADE,
  confirmada_em timestamptz,
  entregue      boolean NOT NULL DEFAULT false
);

-- New versions of Atlas (issue #53): the last answer from GitHub and the administrator's choices. One row only.
CREATE TABLE IF NOT EXISTS entrada.atualizacao (
  unica          boolean PRIMARY KEY DEFAULT true CHECK (unica),
  ligada         boolean NOT NULL DEFAULT true,       -- the daily check
  canal          text CHECK (canal IN ('estavel','beta')),   -- NULL = follows the installed version
  verificado_em  timestamptz,                         -- last answer
  tentado_em     timestamptz,                         -- last attempt, answered or not
  erro           text,
  releases       jsonb NOT NULL DEFAULT '[]'::jsonb
);
-- "Later", per account and per version.
CREATE TABLE IF NOT EXISTS entrada.atualizacao_adiada (
  conta   text PRIMARY KEY REFERENCES entrada.contas(nome) ON DELETE CASCADE ON UPDATE CASCADE,
  versao  text NOT NULL,
  ate     timestamptz NOT NULL
);
