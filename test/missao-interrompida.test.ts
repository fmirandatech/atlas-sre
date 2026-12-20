import { test } from "node:test";
import assert from "node:assert/strict";
import { guardarInterrompida } from "../src/core/missao-protegida.ts";

test("missão interrompida: guarda a sessão, para continuar depois, e soma o que ela gastou", async () => {
  const chamadas: Array<{ sql: string; p: any[] }> = [];
  await guardarInterrompida(async (sql: string, p: any[] = []) => { chamadas.push({ sql, p }); return [] as any; }, 3, { sessao: "s-1", custoUsd: 0.05, turnos: 7 });
  assert.deepEqual(chamadas[0].p, [3, "s-1", 0.05, 7]);
  assert.match(chamadas[0].sql, /sessao\s*=\s*coalesce\(\$2, sessao\)/);
  assert.match(chamadas[0].sql, /custo_usd\s*=\s*coalesce\(custo_usd, 0\) \+ \$3/);
  assert.doesNotMatch(chamadas[0].sql, /estado/, "o estado é de quem interrompeu ou já continuou");
  await guardarInterrompida(async (_s: string, p: any[] = []) => { chamadas.push({ sql: "", p }); return [] as any; }, 4, { sessao: null, custoUsd: null, turnos: null });
  assert.deepEqual(chamadas[1].p, [4, null, 0, null]);
});

test("toda rodada corre sem conta: ao continuar uma missão, o que o agente faz não sai no nome de quem continuou", async () => {
  const { readFileSync } = await import("node:fs");
  const fonte = readFileSync(new URL("../src/core/missoes.ts", import.meta.url), "utf8");
  assert.match(fonte, /return semConta\(\(\) => protegerRodada\(/);
});
