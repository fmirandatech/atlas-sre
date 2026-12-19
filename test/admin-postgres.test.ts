import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { sqlAdminNovo, sqlRebaixarAdmin, papeisDosPacotes, ATRIBUTOS_ADMIN } from "../src/admin-postgres.ts";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");

test("administrador novo: privilégio mínimo, nunca SUPERUSER, e não mexe num que já existe", () => {
  assert.equal(ATRIBUTOS_ADMIN, "LOGIN CREATEDB CREATEROLE NOSUPERUSER");
  const sql = sqlAdminNovo("atlas_admin");
  assert.match(sql, /IF NOT EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'atlas_admin'\) THEN CREATE ROLE "atlas_admin" LOGIN CREATEDB CREATEROLE NOSUPERUSER;/);
  assert.doesNotMatch(sql, /[^O]SUPERUSER/);
  assert.throws(() => sqlAdminNovo("atlas'; DROP"), /formato/);
});

test("rebaixar: cada papel de pacote vai ao administrador com ADMIN, INHERIT e SET, e só depois sai o SUPERUSER", () => {
  const s = sqlRebaixarAdmin("atlas_admin", 180007, ["atlas_atlas", "atlas_entrada", "atlas_atlas", "atlas_admin"]);
  assert.deepEqual(s, [
    `DO $$BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_atlas' AND NOT rolsuper) THEN GRANT "atlas_atlas" TO "atlas_admin" WITH ADMIN TRUE, INHERIT TRUE, SET TRUE; END IF; END$$;`,
    `DO $$BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'atlas_entrada' AND NOT rolsuper) THEN GRANT "atlas_entrada" TO "atlas_admin" WITH ADMIN TRUE, INHERIT TRUE, SET TRUE; END IF; END$$;`,
    `ALTER ROLE "atlas_admin" LOGIN CREATEDB CREATEROLE NOSUPERUSER;`,
  ]);
  assert.match(sqlRebaixarAdmin("atlas_admin", 150004, ["atlas_a"])[0], /GRANT "atlas_a" TO "atlas_admin" WITH ADMIN OPTION;/);
  assert.deepEqual(sqlRebaixarAdmin("atlas_admin", 180007, []), [`ALTER ROLE "atlas_admin" LOGIN CREATEDB CREATEROLE NOSUPERUSER;`]);
  assert.throws(() => sqlRebaixarAdmin("atlas_admin", 180007, ['x"; DROP ROLE y; --']), /formato/);
});

test("papéis dos pacotes: só o ATLAS_DB_USER dos secrets-<id>.env, sem o do administrador nem valor nenhum", () => {
  const cfg = mkdtempSync(join(tmpdir(), "cfg-admin-"));
  writeFileSync(join(cfg, "secrets-atlas.env"), "# x\nATLAS_DB_USER=atlas_atlas\nATLAS_DB_PASSWORD=" + "ab".repeat(32) + "\n");
  writeFileSync(join(cfg, "secrets-entrada.env"), "ATLAS_DB_USER=atlas_entrada\nATLAS_DB_PASSWORD=x\n");
  writeFileSync(join(cfg, "secrets-admin.env"), "ATLAS_DB_ADMIN_USER=atlas_admin\nATLAS_DB_USER=nao_entra\n");
  writeFileSync(join(cfg, "secrets.env"), "ATLAS_DB_USER=comum\n");
  writeFileSync(join(cfg, "secrets-ruim.env"), "ATLAS_DB_USER=Nome Ruim\n");
  assert.deepEqual(papeisDosPacotes(cfg), ["atlas_atlas", "atlas_entrada"]);
  assert.deepEqual(papeisDosPacotes(join(cfg, "nao-existe")), []);
});

test("instalar.sh: o administrador nasce sem superusuário, a senha não vai na linha de comando e o SQL não passa por cano calado", () => {
  const sh = readFileSync(join(RAIZ, "instalar.sh"), "utf8");
  assert.doesNotMatch(sh, /LOGIN SUPERUSER/);
  assert.match(sh, /admin-postgres\.ts" novo atlas_admin/);
  assert.match(sh, /admin-postgres\.ts" rebaixar atlas_admin "\$VERSAO_PG" "\$CFG"/);
  assert.doesNotMatch(sh, /-c "ALTER ROLE atlas_admin PASSWORD/);
  assert.doesNotMatch(sh, /"\$NODE" "\$RAIZ\/src\/admin-postgres\.ts"[^\n]*\| sudo/);
  assert.match(sh, /psql -X -q -1 -v ON_ERROR_STOP=1/);
});
