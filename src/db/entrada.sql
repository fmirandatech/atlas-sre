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
