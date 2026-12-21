/** Só roda num banco temporário (ATLAS_TESTE_ENTRADA_DB=1); sem isso, pulado. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pular = !process.env.ATLAS_TESTE_ENTRADA_DB;
const { q, pool } = await import("../src/db/client.ts");
const c = await import("../src/entrada/contas.ts");
const t = await import("../src/entrada/terminais.ts");
after(async () => { await pool.end(); });

async function preparar() {
  await q(readFileSync(new URL("../src/db/entrada.sql", import.meta.url), "utf8"));
  await q(readFileSync(new URL("../src/db/entrada.sql", import.meta.url), "utf8"));
  const nome = `tt${Date.now() % 1e9}`;
  await c.criarConta(q, { nome, senha: "senha bem comprida", papel: "operador", pacotes: ["a"] });
  return nome;
}

test("conectar: o código vale uma vez, a troca entrega a chave uma vez, e a chave identifica a conta", { skip: pular }, async () => {
  const conta = await preparar();
  const cx = await t.criarConexao(q, "notebook de teste", "192.0.2.5");
  assert.deepEqual(await t.trocar(q, cx.troca), { estado: "esperando" });
  assert.equal(await t.confirmarConexao(q, conta, "AAA-AAA"), null);
  assert.equal(await t.confirmarConexao(q, conta, cx.codigo.toLowerCase()), "notebook de teste");
  assert.equal(await t.confirmarConexao(q, conta, cx.codigo), null);   // uma vez só
  const r = await t.trocar(q, cx.troca);
  assert.equal(r.estado, "pronta"); assert.match(r.chave!, /^atl_/);
  assert.equal((await t.trocar(q, cx.troca)).estado, "invalida");      // entregue uma vez só
  const guardadas = await q<any>(`SELECT hash FROM entrada.terminais WHERE conta=$1`, [conta]);
  assert.equal(guardadas.length, 1); assert.ok(!guardadas[0].hash.toString("utf8").includes(r.chave!.slice(4)));
  const quem = await t.contaDaChave(q, r.chave!);
  assert.equal(quem?.conta.nome, conta); assert.equal(quem?.terminal, "notebook de teste");
  assert.equal((await t.listarTerminais(q, conta)).length, 1);
});

test("conexão vencida não confirma; chave revogada, parada há 90 dias ou de conta desativada não vale", { skip: pular }, async () => {
  const conta = await preparar();
  const velha = await t.criarConexao(q, "velha", "192.0.2.5");
  await q(`UPDATE entrada.conexoes SET expira_em = now() - interval '1 second' WHERE codigo=$1`, [velha.codigo]);
  assert.equal(await t.confirmarConexao(q, conta, velha.codigo), null);
  const chave = async (nome: string) => { const x = await t.criarConexao(q, nome, "192.0.2.5"); await t.confirmarConexao(q, conta, x.codigo); return (await t.trocar(q, x.troca)).chave!; };
  const a = await chave("a"), b = await chave("b"), d = await chave("d");
  const [la] = (await t.listarTerminais(q, conta)).filter((x) => x.nome === "a");
  assert.equal(await t.revogarTerminal(q, "outra-conta", la.id), false);
  assert.equal(await t.revogarTerminal(q, conta, la.id), true);
  assert.equal(await t.contaDaChave(q, a), null);
  await q(`UPDATE entrada.terminais SET usado_em = now() - interval '91 days' WHERE conta=$1 AND nome='b'`, [conta]);
  assert.equal(await t.contaDaChave(q, b), null);
  assert.ok(await t.contaDaChave(q, d));
  await c.alterarConta(q, conta, { senha: "outra senha bem comprida" });   // trocar a senha revoga todas
  assert.equal(await t.contaDaChave(q, d), null);
});

test("trocar a senha também anula a conexão já confirmada e ainda não trocada", { skip: pular }, async () => {
  const conta = await preparar();
  const cx = await t.criarConexao(q, "meio do caminho", "192.0.2.5");
  await t.confirmarConexao(q, conta, cx.codigo);
  await c.alterarConta(q, conta, { senha: "mais uma senha comprida" });
  assert.equal((await t.trocar(q, cx.troca)).estado, "invalida");
});
