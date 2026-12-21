/** Conexão com o banco da entrada (atlas_entrada), com o usuário de ~/.config/atlas/secrets-entrada.env. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { readEnvFile, segredosDoPacote, credencialDoBanco, config } from "../config.ts";
import { comBancoDeVolta, vigiarConexoes } from "../db/queda.ts";
import type { Q } from "./contas.ts";

export async function abrirBanco(): Promise<{ q: Q; fechar: () => Promise<void> }> {
  const arq = segredosDoPacote("entrada");
  const cred = credencialDoBanco({ id: "entrada", banco: "atlas_entrada" }, { doPacote: existsSync(arq) ? readEnvFile(arq) : null, comuns: {} });
  const pool = new pg.Pool({ host: config.db.host, port: config.db.port, database: "atlas_entrada", user: cred.user, password: cred.password, max: 5 });
  vigiarConexoes(pool);
  const q: Q = async (sql, params = []) => (await comBancoDeVolta(() => pool.query(sql, params))).rows;
  await q(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "db", "entrada.sql"), "utf8"));
  return { q, fechar: () => pool.end() };
}
