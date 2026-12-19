import { test } from "node:test";
import assert from "node:assert/strict";
import { sqlDoPacote, sqlDeTransferencia, verificadorScram } from "../src/provisionar.ts";

const SENHA = "ab".repeat(32);

test("sqlDoPacote: papel sem poder de administrador, banco do papel e conexão só dele", () => {
  const sal = Buffer.alloc(16, 7);
  const v = verificadorScram(SENHA, sal);
  const s = sqlDoPacote("cliente-a", "atlas_cliente_a", SENHA, { versao: 180007, sal });
  assert.deepEqual(s.papel, [`CREATE ROLE "atlas_cliente_a" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${v}'`]);
  // Ajustar um papel que existe: sem NOSUPERUSER (só superusuário pode escrever esse atributo).
  assert.deepEqual(s.senha, [`ALTER ROLE "atlas_cliente_a" LOGIN NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${v}'`]);
  assert.deepEqual(s.ajuste, [`ALTER ROLE "atlas_cliente_a" LOGIN NOCREATEDB NOCREATEROLE NOINHERIT`]);
  assert.deepEqual(s.pertenca, [`GRANT "atlas_cliente_a" TO CURRENT_USER WITH INHERIT TRUE, SET TRUE`]);
  assert.deepEqual(sqlDoPacote("cliente-a", "atlas_cliente_a", SENHA, { versao: 150004 }).pertenca, [`GRANT "atlas_cliente_a" TO CURRENT_USER`]);
  assert.deepEqual(s.banco, [`CREATE DATABASE "atlas_cliente_a" OWNER "atlas_cliente_a"`]);
  assert.deepEqual(s.acesso, [`REVOKE CONNECT ON DATABASE "atlas_cliente_a" FROM PUBLIC`, `GRANT CONNECT ON DATABASE "atlas_cliente_a" TO "atlas_cliente_a"`]);
});

test("verificadorScram: a senha em claro nunca vai ao SQL; formato que o Postgres aceita", () => {
  const s = sqlDoPacote("cliente-a", "atlas_cliente_a", SENHA);
  for (const linha of [...s.papel, ...s.senha]) assert.equal(linha.includes(SENHA), false);
  assert.match(verificadorScram(SENHA), /^SCRAM-SHA-256\$4096:[A-Za-z0-9+\/]{22}==\$[A-Za-z0-9+\/]{43}=:[A-Za-z0-9+\/]{43}=$/);
  // Mesmo sal, mesmo verificador; sal novo a cada chamada.
  assert.equal(verificadorScram(SENHA, Buffer.alloc(16, 1)), verificadorScram(SENHA, Buffer.alloc(16, 1)));
  assert.notEqual(verificadorScram(SENHA), verificadorScram(SENHA));
});

test("sqlDoPacote: id, banco ou senha fora do formato não viram SQL", () => {
  assert.throws(() => sqlDoPacote('a";DROP', "atlas_a", SENHA), /id/);
  assert.throws(() => sqlDoPacote("a", 'atlas_a"; DROP DATABASE x; --', SENHA), /banco/);
  assert.throws(() => sqlDoPacote("a", "atlas_a", "x' OR '1"), /senha/);
  assert.throws(() => sqlDoPacote("a", "atlas_a", "ab"), /senha/);
});

test("sqlDeTransferencia: um ALTER por objeto e o banco por último", () => {
  const s = sqlDeTransferencia("atlas_a", [
    { tipo: "schema", nome: "atlas" }, { tipo: "table", nome: "atlas.missoes" }, { tipo: "sequence", nome: "atlas.seq_x" },
    { tipo: "view", nome: "atlas.v" }, { tipo: "function", nome: "atlas.f(integer)" }, { tipo: "type", nome: "atlas.estado" },
  ]);
  assert.deepEqual(s, [
    `ALTER SCHEMA atlas OWNER TO "atlas_a"`, `ALTER TABLE atlas.missoes OWNER TO "atlas_a"`, `ALTER SEQUENCE atlas.seq_x OWNER TO "atlas_a"`,
    `ALTER VIEW atlas.v OWNER TO "atlas_a"`, `ALTER ROUTINE atlas.f(integer) OWNER TO "atlas_a"`, `ALTER TYPE atlas.estado OWNER TO "atlas_a"`,
    `ALTER DATABASE "atlas_a" OWNER TO "atlas_a"`,
  ]);
  assert.throws(() => sqlDeTransferencia("atlas_a", [{ tipo: "drop" as any, nome: "x" }]), /tipo/);
});

// Contra um Postgres de verdade: ATLAS_TESTE_PG_ADMIN="usuario:senha" de um administrador (host e porta do config.env).
const ADMIN = process.env.ATLAS_TESTE_PG_ADMIN;
test("provisionar duas vezes: usuário sem poder de administrador e a senha não muda", { skip: !ADMIN && "sem ATLAS_TESTE_PG_ADMIN" }, async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const base = mkdtempSync(join(tmpdir(), "prov-"));
  const pasta = join(base, "pacote"); mkdirSync(join(pasta, ".atlas"), { recursive: true });
  writeFileSync(join(pasta, ".atlas", "pacote.yaml"), "nome: Teste\n");
  const reg = join(base, "pacotes.yaml");
  writeFileSync(reg, `pacotes:\n  - { id: teste-prov, nome: Teste, pasta: ${pasta}, banco: atlas_teste_prov, porta_core: 18809, porta_web: 18808 }\n`);
  const [u, ...p] = ADMIN!.split(":");
  Object.assign(process.env, { ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: base, ATLAS_DB_ADMIN_USER: u, ATLAS_DB_ADMIN_PASSWORD: p.join(":") });
  const { provisionar } = await import("../src/provisionar.ts");
  const { config } = await import("../src/config.ts");
  const pg = (await import("pg")).default;
  const admin = new pg.Client({ host: config.db.host, port: config.db.port, database: "postgres", user: u, password: p.join(":") });
  await admin.connect();
  try {
    await provisionar("teste-prov", { instalar: false });
    const segredo1 = readFileSync(join(base, "secrets-teste-prov.env"), "utf8");
    await provisionar("teste-prov", { instalar: false });
    assert.equal(readFileSync(join(base, "secrets-teste-prov.env"), "utf8"), segredo1);
    const { rows } = await admin.query("SELECT rolsuper, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = 'atlas_teste_prov'");
    assert.deepEqual(rows[0], { rolsuper: false, rolcreatedb: false, rolcreaterole: false });
    const dono = await admin.query("SELECT pg_get_userbyid(datdba) AS d FROM pg_database WHERE datname = 'atlas_teste_prov'");
    assert.equal(dono.rows[0].d, "atlas_teste_prov");
    const senha = /ATLAS_DB_PASSWORD=(\w+)/.exec(segredo1)![1];
    const comoPacote = new pg.Client({ host: config.db.host, port: config.db.port, database: "atlas_teste_prov", user: "atlas_teste_prov", password: senha });
    await comoPacote.connect();
    const t = await comoPacote.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'atlas'");
    assert.ok(t.rows[0].n > 5, "o schema do núcleo foi aplicado como o usuário do pacote");
    await comoPacote.end();
  } finally {
    await admin.query("DROP DATABASE IF EXISTS atlas_teste_prov WITH (FORCE)").catch(() => {});
    await admin.query("DROP ROLE IF EXISTS atlas_teste_prov").catch(() => {});
    await admin.end();
  }
});

test("provisionar --migrar: banco que já existe passa inteiro ao usuário do pacote", { skip: !ADMIN && "sem ATLAS_TESTE_PG_ADMIN" }, async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const base = mkdtempSync(join(tmpdir(), "prov-mig-"));
  const pasta = join(base, "pacote"); mkdirSync(join(pasta, ".atlas"), { recursive: true });
  writeFileSync(join(pasta, ".atlas", "pacote.yaml"), "nome: Migrar\n");
  const reg = join(base, "pacotes.yaml");
  writeFileSync(reg, `pacotes:\n  - { id: teste-mig, nome: M, pasta: ${pasta}, banco: atlas_teste_mig, porta_core: 18819, porta_web: 18818 }\n`);
  const [u, ...p] = ADMIN!.split(":");
  Object.assign(process.env, { ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: base, ATLAS_DB_ADMIN_USER: u, ATLAS_DB_ADMIN_PASSWORD: p.join(":") });
  const { config } = await import("../src/config.ts");
  const pg = (await import("pg")).default;
  const cli = (database: string) => new pg.Client({ host: config.db.host, port: config.db.port, database, user: u, password: p.join(":") });
  const admin = cli("postgres"); await admin.connect();
  try {
    await admin.query("CREATE DATABASE atlas_teste_mig");
    const nele = cli("atlas_teste_mig"); await nele.connect();
    await nele.query(`CREATE SCHEMA atlas; CREATE SCHEMA bom_dia; CREATE TYPE atlas.estado AS ENUM ('a','b');
      CREATE TABLE atlas.t (id serial PRIMARY KEY, e atlas.estado); CREATE TABLE bom_dia.x (id int);
      CREATE VIEW atlas.v AS SELECT id FROM atlas.t; CREATE SEQUENCE atlas.solta;
      CREATE FUNCTION atlas.f(i integer) RETURNS integer LANGUAGE sql AS 'SELECT i'; INSERT INTO atlas.t (e) VALUES ('a');`);
    await nele.end();
    const { provisionar } = await import("../src/provisionar.ts");
    await provisionar("teste-mig", { migrar: true, instalar: false });
    const v = cli("atlas_teste_mig"); await v.connect();
    const { rows } = await v.query(`SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('atlas','bom_dia') AND pg_get_userbyid(c.relowner) <> 'atlas_teste_mig'`);
    assert.equal(rows[0].n, 0, "todos os objetos são do usuário do pacote");
    const f = await v.query(`SELECT pg_get_userbyid(proowner) AS d FROM pg_proc WHERE proname = 'f'`);
    assert.equal(f.rows[0].d, "atlas_teste_mig");
    const s = await v.query(`SELECT pg_get_userbyid(nspowner) AS d FROM pg_namespace WHERE nspname = 'bom_dia'`);
    assert.equal(s.rows[0].d, "atlas_teste_mig");
    await v.end();
  } finally {
    await admin.query("DROP DATABASE IF EXISTS atlas_teste_mig WITH (FORCE)").catch(() => {});
    await admin.query("DROP ROLE IF EXISTS atlas_teste_mig").catch(() => {});
    await admin.end();
  }
});

import { checarExistentes } from "../src/provisionar.ts";
test("checarExistentes: papel ou banco alheio não é tomado; superusuário e o administrador nunca", () => {
  const base = { banco: "atlas_a", admin: "adm", migrar: false, papelExiste: false, papelSuper: false, temSegredo: false, bancoExiste: false, donoDoBanco: null as string | null };
  assert.equal(checarExistentes(base), null);
  assert.equal(checarExistentes({ ...base, papelExiste: true, temSegredo: true, bancoExiste: true, donoDoBanco: "atlas_a" }), null);
  assert.match(checarExistentes({ ...base, papelExiste: true }) ?? "", /já existe/);
  assert.match(checarExistentes({ ...base, bancoExiste: true, donoDoBanco: "plantao" }) ?? "", /dono/);
  assert.equal(checarExistentes({ ...base, migrar: true, papelExiste: true, bancoExiste: true, donoDoBanco: "plantao" }), null);
  assert.match(checarExistentes({ ...base, migrar: true, papelExiste: true, papelSuper: true }) ?? "", /superusuário/);
  assert.match(checarExistentes({ ...base, migrar: true, banco: "adm" }) ?? "", /administrador/);
});
