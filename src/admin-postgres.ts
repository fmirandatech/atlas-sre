#!/usr/bin/env node
/**
 * O administrador do Postgres que o provisionador usa (atlas_admin), com privilégio mínimo:
 * LOGIN CREATEDB CREATEROLE NOSUPERUSER. O instalador (instalar.sh) roda como o usuário postgres o SQL
 * que este módulo escreve. Sem dependências: o instalador chama antes do npm ci.
 *
 *   node src/admin-postgres.ts novo <admin>                    # cria o administrador, se não existe
 *   node src/admin-postgres.ts rebaixar <admin> <versao> <cfg> # superusuário de antes vira mínimo
 *
 * Rebaixar é seguro para o que o Atlas já criou: antes de tirar o SUPERUSER, cada papel de pacote
 * (o ATLAS_DB_USER dos ~/.config/atlas/secrets-<id>.env) é dado ao administrador com ADMIN, INHERIT e
 * SET. Sem isso, do Postgres 16 em diante ele não conseguiria trocar a senha do papel, criar o banco
 * com esse dono nem ajustar o CONNECT, porque papéis criados por superusuário não ficam com a
 * pertença que o CREATEROLE daria. Tudo numa transação só (psql -1): ou tudo vale, ou nada muda.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const RE_PAPEL = /^[a-z_][a-z0-9_]{0,62}$/;
export const ATRIBUTOS_ADMIN = "LOGIN CREATEDB CREATEROLE NOSUPERUSER";

function conferir(nome: string, o_que: string): string {
  if (!RE_PAPEL.test(nome)) throw new Error(`${o_que} fora do formato: ${JSON.stringify(nome)}`);
  return nome;
}

/** Cria o administrador com privilégio mínimo, se ainda não existe. Não mexe num que já existe. Pura. */
export function sqlAdminNovo(admin: string): string {
  const a = conferir(admin, "administrador");
  return `DO $$BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${a}') THEN CREATE ROLE "${a}" ${ATRIBUTOS_ADMIN}; END IF; END$$;`;
}

/**
 * Rebaixa um administrador superusuário para o mínimo, dando antes a ele cada papel de pacote que
 * existe e não é superusuário (papel superusuário o provisionador já recusa). Pura.
 * versao: server_version_num do Postgres.
 */
export function sqlRebaixarAdmin(admin: string, versao: number, papeis: string[]): string[] {
  const a = conferir(admin, "administrador");
  const out: string[] = [];
  for (const p of [...new Set(papeis)]) {
    conferir(p, "papel de pacote");
    if (p === a) continue;
    const grant = versao >= 160000 ? `GRANT "${p}" TO "${a}" WITH ADMIN TRUE, INHERIT TRUE, SET TRUE` : `GRANT "${p}" TO "${a}" WITH ADMIN OPTION`;
    out.push(`DO $$BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${p}' AND NOT rolsuper) THEN ${grant}; END IF; END$$;`);
  }
  out.push(`ALTER ROLE "${a}" ${ATRIBUTOS_ADMIN};`);
  return out;
}

/** Os papéis de pacote que o Atlas criou: o ATLAS_DB_USER de cada secrets-<id>.env da pasta (só o nome). */
export function papeisDosPacotes(cfg: string): string[] {
  const out: string[] = [];
  let arquivos: string[] = [];
  try { arquivos = readdirSync(cfg); } catch { return []; }
  for (const f of arquivos.sort()) {
    if (!/^secrets-[a-z0-9][a-z0-9-]{0,40}\.env$/.test(f) || f === "secrets-admin.env") continue;
    let texto = "";
    try { texto = readFileSync(join(cfg, f), "utf8"); } catch { continue; }
    const m = /^ATLAS_DB_USER=([a-z_][a-z0-9_]{0,62})\s*$/m.exec(texto);
    if (m) out.push(m[1]);
  }
  return out;
}

if (import.meta.filename === process.argv[1]) {
  const [modo, admin, versao, cfg] = process.argv.slice(2);
  try {
    if (modo === "novo" && admin) console.log(sqlAdminNovo(admin));
    else if (modo === "rebaixar" && admin && /^\d+$/.test(versao ?? "") && cfg) console.log(sqlRebaixarAdmin(admin, Number(versao), papeisDosPacotes(cfg)).join("\n"));
    else { console.error("uso: node src/admin-postgres.ts novo <admin> | rebaixar <admin> <server_version_num> <pasta ~/.config/atlas>"); process.exit(2); }
  } catch (e: any) { console.error(e.message); process.exit(1); }
}
