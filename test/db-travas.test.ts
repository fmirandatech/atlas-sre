/** As travas (CHECK) do banco aceitam tudo o que o código grava. Sem banco: lê o SQL. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AUTONOMIAS } from "../src/core/autonomia.ts";
import { ORDEM_AUTONOMIA } from "../src/core/tripulacao.ts";

const sql = readFileSync(new URL("../src/db/atlas.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");
/** A última definição da trava vale: num banco que já existe, o CREATE TABLE não roda de novo. */
const aceitos = (trava: string) => [...(([...sql.matchAll(new RegExp(`ADD CONSTRAINT ${trava} CHECK \\(\\w+ IN \\(([^)]*)\\)`, "g"))].at(-1)?.[1]) ?? "").matchAll(/'([^']+)'/g)].map((m) => m[1]);

test("missoes.autonomia aceita todos os modos que a tela oferece, e o valor antigo", () => {
  const banco = aceitos("missoes_autonomia_check");
  for (const a of new Set([...Object.keys(AUTONOMIAS), ...ORDEM_AUTONOMIA, "executa-nao-prod"])) assert.ok(banco.includes(a), a);
  assert.match(sql, /DROP CONSTRAINT IF EXISTS missoes_autonomia_check/);
});
