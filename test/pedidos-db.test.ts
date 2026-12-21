/** Só roda num banco temporário (ATLAS_TESTE_DB=1); sem isso, pulado. */
import { test, after } from "node:test";
import assert from "node:assert/strict";

const pular = !process.env.ATLAS_TESTE_DB;
process.env.ATLAS_MISSOES_SIMULTANEAS = "0";   // nenhuma vaga: a fila não inicia agente nenhum durante o teste
const { q, pool } = await import("../src/db/client.ts");
after(async () => { await pool.end(); });

test("a mesma chave de pedido, mesmo ao mesmo tempo, abre uma missão só; sem chave, cada uma é uma", { skip: pular }, async () => {
  const { migrate } = await import("../src/db/migrate.ts");
  await migrate(); await migrate();
  const { criarMissao } = await import("../src/core/missoes.ts");
  const n = { pedido: "relatório", agente: "atlas", autonomia: "propoe", origem: "outro-pacote", pedido_chave: `atlas:${Date.now()}` };
  const ids = await Promise.all([criarMissao(n), criarMissao(n), criarMissao(n)]);
  assert.equal(new Set(ids.map(Number)).size, 1);
  const evs = await q(`SELECT 1 FROM atlas.eventos WHERE missao_id=$1 AND tipo='estado' AND dados->>'para'='fila'`, [ids[0]]);
  assert.equal(evs.length, 1);
  const { pedido_chave: _c, ...sem } = n;
  assert.notEqual(Number(await criarMissao(sem)), Number(await criarMissao(sem)));
});
