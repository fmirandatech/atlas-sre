#!/usr/bin/env node
/**
 * Aplica o schema. Idempotente (tudo é IF NOT EXISTS), então roda sempre no
 * início do orquestrador em vez de virar um passo manual que alguém esquece.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../config.ts";
import { pool } from "./client.ts";

/** Schemas do núcleo primeiro (atlas e o bom_dia do briefing); depois o SQL de cada pacote carregado. */
export async function migrate(): Promise<void> {
  const { pacotes } = await import("../core/pacote.ts");
  const arquivos = [join(ROOT, "src", "db", "atlas.sql"), join(ROOT, "src", "db", "briefing.sql"), ...pacotes.flatMap((p) => p.migracoes ?? [])];
  for (const arq of arquivos) await pool.query(readFileSync(arq, "utf8"));
}

if (import.meta.filename === process.argv[1]) {
  await migrate();
  const { rows } = await pool.query(
    `SELECT table_schema || '.' || table_name AS table_name FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema','public') ORDER BY 1`,
  );
  console.log("schemas aplicados. tabelas:", rows.map((r: any) => r.table_name).join(", "));
  await pool.end();
}
