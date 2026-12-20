/** Pool do Postgres. Toda sessão já nasce com o search_path no schema do Atlas (briefing em bom_dia). */
import pg from "pg";
import { config } from "../config.ts";
import { comBancoDeVolta, vigiarConexoes } from "./queda.ts";

// O driver devolve DATE como string local por default; queremos 'YYYY-MM-DD' cru.
pg.types.setTypeParser(1082, (v: string) => v);

export const pool = new pg.Pool({
  host: config.db.host,
  port: config.db.port,
  database: config.db.database,
  user: config.db.user,
  password: config.db.password,
  max: 4,
  application_name: "atlas",
  // search_path na string de conexão em vez de um `SET` no evento `connect`:
  // o listener dispara uma query concorrente com a primeira do chamador, o que o
  // pg 9 vai recusar (DeprecationWarning hoje).
  options: `-c search_path=${config.db.schema},public`,
});

vigiarConexoes(pool);

export async function q<T = any>(text: string, params: any[] = []): Promise<T[]> {
  const { rows } = await comBancoDeVolta(() => pool.query(text, params));
  return rows as T[];
}

export async function one<T = any>(text: string, params: any[] = []): Promise<T | undefined> {
  return (await q<T>(text, params))[0];
}

export async function close(): Promise<void> {
  await pool.end();
}
