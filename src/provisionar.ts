#!/usr/bin/env node
/**
 * Provisionador de um pacote do registro: cria o usuário e o banco do Postgres do pacote, grava a
 * credencial dele (~/.config/atlas/secrets-<id>.env, 0600), aplica o schema como esse usuário e
 * instala e liga a instância. É o ÚNICO processo que usa a credencial de administrador do Postgres
 * (~/.config/atlas/secrets-admin.env); a instância só pede `systemctl --user start atlas-provisionar@<id>`.
 * Idempotente: rodar de novo não recria nada nem troca uma senha que já está gravada.
 *
 *   node src/provisionar.ts <id>             # pacote novo (pela Configuração › Pacotes)
 *   node src/provisionar.ts <id> --migrar    # pacote que já tem banco: passa os objetos ao usuário do pacote
 *
 * A senha nunca vai ao terminal, ao journal nem ao arquivo de estado. Nem ao Postgres: o que vai no
 * SQL é o verificador SCRAM-SHA-256, calculado aqui (o mesmo que o \password do psql manda).
 *
 * O administrador do Postgres não precisa ser superusuário: LOGIN CREATEDB CREATEROLE NOSUPERUSER
 * basta. Do Postgres 16 em diante, quem tem CREATEROLE só administra os papéis que criou (ou que lhe
 * foram dados WITH ADMIN), e para criar um banco com dono x precisa poder assumir x: por isso o
 * provisionador concede a si mesmo o papel do pacote (SET e INHERIT) antes de criar o banco.
 */
import { execFileSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const RE_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const RE_BANCO = /^[a-z_][a-z0-9_]{0,62}$/;
/** Atributos do papel de um pacote ao criar. */
const ATRIBUTOS = "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT";
/** Ao ajustar um papel que já existe: sem NOSUPERUSER, que só um superusuário pode escrever (mesmo sem mudar nada). */
const ATRIBUTOS_AJUSTE = "LOGIN NOCREATEDB NOCREATEROLE NOINHERIT";

/**
 * O verificador SCRAM-SHA-256 de uma senha, no formato que o Postgres guarda e aceita em PASSWORD
 * (RFC 5802/7677, 4096 iterações, sal de 16 bytes). A senha é hex, então o SASLprep não muda nada. Pura.
 */
export function verificadorScram(senha: string, sal: Buffer = randomBytes(16), iteracoes = 4096): string {
  const salgada = pbkdf2Sync(senha, sal, iteracoes, 32, "sha256");
  const chaveCliente = createHmac("sha256", salgada).update("Client Key").digest();
  const armazenada = createHash("sha256").update(chaveCliente).digest();
  const chaveServidor = createHmac("sha256", salgada).update("Server Key").digest();
  return `SCRAM-SHA-256$${iteracoes}:${sal.toString("base64")}$${armazenada.toString("base64")}:${chaveServidor.toString("base64")}`;
}

/**
 * O SQL do usuário, do banco e do acesso de um pacote. Pura; lança se algo não estiver no formato.
 * versao: server_version_num do Postgres (decide a forma da concessão ao administrador).
 */
export function sqlDoPacote(id: string, banco: string, senha: string, o: { versao?: number; sal?: Buffer } = {}): { papel: string[]; senha: string[]; ajuste: string[]; pertenca: string[]; banco: string[]; acesso: string[] } {
  if (!RE_ID.test(id)) throw new Error(`id de pacote inválido: ${JSON.stringify(id)}`);
  if (!RE_BANCO.test(banco)) throw new Error(`nome de banco inválido: ${JSON.stringify(banco)}`);
  if (!/^[0-9a-f]{64}$/.test(senha)) throw new Error("senha fora do formato (64 hex)");
  const b = `"${banco}"`;
  const verificador = verificadorScram(senha, o.sal);
  return {
    papel: [`CREATE ROLE ${b} ${ATRIBUTOS} PASSWORD '${verificador}'`],
    senha: [`ALTER ROLE ${b} ${ATRIBUTOS_AJUSTE} PASSWORD '${verificador}'`],
    ajuste: [`ALTER ROLE ${b} ${ATRIBUTOS_AJUSTE}`],
    // O administrador passa a poder assumir o papel (para criar o banco com ele de dono) e usar os
    // direitos de dono (para o REVOKE/GRANT CONNECT). O papel do pacote não ganha nada com isso.
    pertenca: [(o.versao ?? 160000) >= 160000 ? `GRANT ${b} TO CURRENT_USER WITH INHERIT TRUE, SET TRUE` : `GRANT ${b} TO CURRENT_USER`],
    banco: [`CREATE DATABASE ${b} OWNER ${b}`],
    acesso: [`REVOKE CONNECT ON DATABASE ${b} FROM PUBLIC`, `GRANT CONNECT ON DATABASE ${b} TO ${b}`],
  };
}

/** Motivo para não seguir com o papel e o banco que já existem, ou null. Pura. */
export function checarExistentes(x: { banco: string; admin: string; migrar: boolean; papelExiste: boolean; papelSuper: boolean; temSegredo: boolean; bancoExiste: boolean; donoDoBanco: string | null }): string | null {
  if (x.banco === x.admin) return `o banco ${x.banco} tem o nome do administrador do Postgres; escolha outro`;
  if (x.papelSuper) return `o usuário ${x.banco} é superusuário no Postgres; o Atlas não rebaixa um usuário que não criou`;
  if (x.migrar) return null;
  if (x.papelExiste && !x.temSegredo) return `o usuário ${x.banco} já existe no Postgres e não é deste pacote (sem secrets do pacote); use outro id ou --migrar`;
  if (x.bancoExiste && x.donoDoBanco !== x.banco) return `o banco ${x.banco} já existe e o dono é ${x.donoDoBanco}; use outro id ou --migrar`;
  return null;
}

export type Objeto = { tipo: "schema" | "table" | "sequence" | "view" | "materialized view" | "function" | "type" | "domain"; nome: string };
const ALTER: Record<Objeto["tipo"], string> = {
  schema: "SCHEMA", table: "TABLE", sequence: "SEQUENCE", view: "VIEW", "materialized view": "MATERIALIZED VIEW",
  function: "ROUTINE", type: "TYPE", domain: "DOMAIN",
};

/** Um ALTER ... OWNER por objeto (nomes já citados pelo próprio Postgres) e o do banco por último. Pura. */
export function sqlDeTransferencia(banco: string, objetos: Objeto[]): string[] {
  if (!RE_BANCO.test(banco)) throw new Error(`nome de banco inválido: ${JSON.stringify(banco)}`);
  const out = objetos.map((o) => {
    const t = ALTER[o.tipo];
    if (!t) throw new Error(`tipo de objeto desconhecido: ${JSON.stringify(o.tipo)}`);
    return `ALTER ${t} ${o.nome} OWNER TO "${banco}"`;
  });
  return [...out, `ALTER DATABASE "${banco}" OWNER TO "${banco}"`];
}

// Objetos do banco que não são do sistema nem de extensão; nomes citados pelo Postgres (format %I, regprocedure).
const SQL_OBJETOS = `
WITH ext AS (SELECT objid FROM pg_depend WHERE deptype = 'e'),
esq AS (SELECT oid, nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema')
SELECT 'schema' AS tipo, format('%I', nspname) AS nome FROM esq WHERE nspname <> 'public' AND oid NOT IN (SELECT objid FROM ext)
UNION ALL
SELECT CASE c.relkind WHEN 'r' THEN 'table' WHEN 'p' THEN 'table' WHEN 'v' THEN 'view' WHEN 'm' THEN 'materialized view' ELSE 'sequence' END,
       format('%I.%I', e.nspname, c.relname)
  FROM pg_class c JOIN esq e ON e.oid = c.relnamespace
 WHERE c.relkind IN ('r','p','v','m','S') AND c.oid NOT IN (SELECT objid FROM ext)
   AND NOT (c.relkind = 'S' AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype IN ('a','i')))
UNION ALL
SELECT 'function', p.oid::regprocedure::text FROM pg_proc p JOIN esq e ON e.oid = p.pronamespace
 WHERE p.prokind IN ('f','p') AND p.oid NOT IN (SELECT objid FROM ext)
UNION ALL
SELECT CASE t.typtype WHEN 'd' THEN 'domain' ELSE 'type' END, format('%I.%I', e.nspname, t.typname)
  FROM pg_type t JOIN esq e ON e.oid = t.typnamespace
 WHERE t.typtype IN ('e','d') AND t.oid NOT IN (SELECT objid FROM ext)`;

/** O que provisionar: um pacote do registro, ou a entrada única (banco atlas_entrada, schema próprio). Pura. */
export function alvoDoProvisionamento(id: string, doReg: (id: string) => { id: string; banco: string }): { id: string; banco: string; schema: "entrada" | "pacote" } {
  if (id === "entrada") return { id, banco: "atlas_entrada", schema: "entrada" };
  const r = doReg(id);
  return { id: r.id, banco: r.banco, schema: "pacote" };
}

export interface Opcoes { migrar?: boolean; instalar?: boolean }

/** Provisiona o pacote <id> do registro. Ver o cabeçalho. */
export async function provisionar(id: string, opts: Opcoes = {}): Promise<void> {
  const { doRegistro, lerRegistro, CAMINHO_REGISTRO } = await import("./registro.ts");
  const { config, readEnvFile, segredosDoPacote } = await import("./config.ts");
  const pg = (await import("pg")).default;
  const reg = alvoDoProvisionamento(id, (x) => doRegistro(x, lerRegistro(process.env.ATLAS_REGISTRO || CAMINHO_REGISTRO)));
  const arqEstado = join(dirname(segredosDoPacote(id)), `provisionar-${id}.json`);
  const estado = (passo: string, ok: boolean, erro?: string) => {
    mkdirSync(dirname(arqEstado), { recursive: true, mode: 0o700 });
    writeFileSync(arqEstado, JSON.stringify({ passo, ok, ...(erro ? { erro } : {}), quando: new Date().toISOString() }));
    console.log(`provisionar ${id}: ${passo}${ok ? "" : ` FALHOU: ${erro}`}`);
  };
  let passo = "credencial de administrador";
  try {
    const admin = process.env.ATLAS_DB_ADMIN_USER ? process.env : readEnvFile(join(dirname(segredosDoPacote(id)), "secrets-admin.env"));
    if (!admin.ATLAS_DB_ADMIN_USER || !admin.ATLAS_DB_ADMIN_PASSWORD) throw new Error("falta ~/.config/atlas/secrets-admin.env com ATLAS_DB_ADMIN_USER e ATLAS_DB_ADMIN_PASSWORD");
    const conectar = async (database: string) => {
      const c = new pg.Client({ host: config.db.host, port: config.db.port, database, user: admin.ATLAS_DB_ADMIN_USER, password: admin.ATLAS_DB_ADMIN_PASSWORD });
      await c.connect();
      return c;
    };
    estado(passo, true);

    passo = "usuário do pacote";
    const arqSegredo = segredosDoPacote(id);
    const temSegredo = existsSync(arqSegredo) && !!readEnvFile(arqSegredo).ATLAS_DB_PASSWORD;
    const senha = randomBytes(32).toString("hex");
    const raiz = await conectar("postgres");
    try {
      // A senha não vai ao servidor, só o verificador SCRAM (sqlDoPacote): não há o que esconder do log,
      // e o administrador não precisa de superusuário para SET log_statement.
      const versao = Number((await raiz.query("SHOW server_version_num")).rows[0].server_version_num);
      const sql = sqlDoPacote(id, reg.banco, senha, { versao });
      const papel = (await raiz.query("SELECT rolsuper FROM pg_roles WHERE rolname = $1", [reg.banco])).rows[0];
      const existe = !!papel;
      const bd = (await raiz.query("SELECT pg_get_userbyid(datdba) AS dono FROM pg_database WHERE datname = $1", [reg.banco])).rows[0];
      const recusa = checarExistentes({ banco: reg.banco, admin: String(admin.ATLAS_DB_ADMIN_USER), migrar: !!opts.migrar, papelExiste: existe,
        papelSuper: papel?.rolsuper === true, temSegredo, bancoExiste: !!bd, donoDoBanco: bd?.dono ?? null });
      if (recusa) throw new Error(recusa);
      if (!existe) for (const s of sql.papel) await raiz.query(s);
      else if (!temSegredo) for (const s of sql.senha) await raiz.query(s);
      else for (const s of sql.ajuste) await raiz.query(s);
      if (!existe || !temSegredo) {
        mkdirSync(dirname(arqSegredo), { recursive: true, mode: 0o700 });
        writeFileSync(arqSegredo, `# Usuário do Postgres do pacote ${id} (gerado pelo provisionador; não compartilhe)\nATLAS_DB_USER=${reg.banco}\nATLAS_DB_PASSWORD=${senha}\n`, { mode: 0o600 });
        chmodSync(arqSegredo, 0o600);
      }
      estado(passo, true);

      passo = "administrador assume o papel do pacote";
      const tipo = versao >= 160000 ? "SET" : "MEMBER";
      const pode = (await raiz.query(`SELECT pg_has_role(current_user, $1, '${tipo}') AND pg_has_role(current_user, $1, 'USAGE') AS ok`, [reg.banco])).rows[0]?.ok === true;
      if (!pode) {
        try { for (const s of sql.pertenca) await raiz.query(s); }
        catch (e: any) {
          throw new Error(`o administrador do Postgres não consegue assumir o papel ${reg.banco} (${e?.message ?? e}). Se ele foi criado quando o administrador era superusuário, rode como postgres: GRANT "${reg.banco}" TO ${admin.ATLAS_DB_ADMIN_USER} WITH ADMIN TRUE, INHERIT TRUE, SET TRUE (veja docs/INSTALAR.md)`);
        }
      }
      estado(passo, true);

      passo = "banco do pacote";
      const temBanco = (await raiz.query("SELECT 1 FROM pg_database WHERE datname = $1", [reg.banco])).rowCount! > 0;
      if (!temBanco) for (const s of sql.banco) await raiz.query(s);
      estado(passo, true);

      if (opts.migrar && temBanco) {
        passo = "transferir os objetos ao usuário do pacote";
        const nele = await conectar(reg.banco);
        try {
          const { rows } = await nele.query(SQL_OBJETOS);
          await nele.query("BEGIN");
          for (const s of sqlDeTransferencia(reg.banco, rows as Objeto[])) await nele.query(s);
          await nele.query("COMMIT");
        } catch (e) { await nele.query("ROLLBACK").catch(() => {}); throw e; }
        finally { await nele.end(); }
        estado(`${passo} (feito)`, true);
      }

      passo = "acesso ao banco";
      for (const s of sql.acesso) await raiz.query(s);
      estado(passo, true);
    } finally { await raiz.end(); }

    const comoPacote = { ...process.env, ATLAS_PACOTE: id, ATLAS_DB_ADMIN_USER: "", ATLAS_DB_ADMIN_PASSWORD: "" };
    if (reg.schema === "entrada") {
      // A entrada aplica o próprio schema ao subir (src/db/entrada.sql, idempotente); aqui só se confere o acesso.
      passo = "acesso da entrada ao banco";
      const cred = readEnvFile(arqSegredo);
      const c = new pg.Client({ host: config.db.host, port: config.db.port, database: reg.banco, user: cred.ATLAS_DB_USER, password: cred.ATLAS_DB_PASSWORD });
      await c.connect(); await c.query("SELECT 1"); await c.end();
      estado(passo, true);
      estado("no ar", true);
      return;
    }
    passo = "schema do pacote";
    execFileSync(process.execPath, [join(config.root, "src", "db", "migrate.ts")], { env: comoPacote, stdio: ["ignore", "ignore", "inherit"], timeout: 120000 });
    estado(passo, true);

    if (opts.instalar !== false) {
      passo = "serviços do pacote";
      execFileSync(process.execPath, [join(config.root, "src", "instalar.ts"), "--sem-build", "--sem-banco", "--sobrescrever", "--ativar"], { env: comoPacote, stdio: ["ignore", "inherit", "inherit"], timeout: 180000 });
      estado(passo, true);
    }
    estado("no ar", true);
  } catch (e: any) {
    estado(passo, false, String(e?.message ?? e).replace(/[0-9a-f]{64}/g, "<senha>").slice(0, 300));
    throw e;
  }
}

if (import.meta.filename === process.argv[1]) {
  const [id, ...resto] = process.argv.slice(2);
  if (!id || !RE_ID.test(id)) { console.error("uso: node src/provisionar.ts <id> [--migrar]"); process.exit(2); }
  const migrar = resto.includes("--migrar");
  await provisionar(id, { migrar, instalar: !migrar && !resto.includes("--sem-instalar") }).then(() => process.exit(0), () => process.exit(1));
}
