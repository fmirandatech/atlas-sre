/** The Mensageiro cards on screen: what the person may do on each, and what is sent. Pure. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ehMensageiro, envioDoCartao, MODOS_DO_CARTAO, fioDosPedidos } from "../ui/src/mensageiro-logica.ts";

test("which cards belong to the Mensageiro", () => {
  assert.equal(ehMensageiro({ categoria: "mensageiro-pedido" }), true);
  assert.equal(ehMensageiro({ categoria: "missao-em-pacote" }), false);
});

test("card 2: the chosen agent and mode go with the approval; never the free mode", () => {
  assert.ok(!MODOS_DO_CARTAO.includes("livre")); assert.ok(!MODOS_DO_CARTAO.includes("auto-nao-prod"));
  assert.deepEqual(envioDoCartao({ categoria: "mensageiro-pedido" }, "aprovar", { obs: "", agente: "plantao", modo: "plano" }), { ok: true, corpo: { decisao: "aprovar", agente: "plantao", modo: "plano" } });
  assert.deepEqual(envioDoCartao({ categoria: "mensageiro-pedido" }, "negar", { obs: "fora do escopo" }), { ok: true, corpo: { decisao: "negar", observacao: "fora do escopo" } });
  assert.equal(envioDoCartao({ categoria: "mensageiro-pedido" }, "aprovar", { obs: "só se der" }).ok, false);
});

test("card 3: the edited reply goes with the approval; one that looks like a secret cannot be sent", () => {
  assert.deepEqual(envioDoCartao({ categoria: "mensageiro-resposta" }, "aprovar", { obs: "", texto: "## O que foi feito\nok" }), { ok: true, corpo: { decisao: "aprovar", texto: "## O que foi feito\nok" } });
  const r = envioDoCartao({ categoria: "mensageiro-resposta" }, "aprovar", { obs: "", texto: "senha: Tr0ub4dor&3xyz" });
  assert.equal(r.ok, false); assert.match((r as any).erro, /segredo/);
  assert.deepEqual(envioDoCartao({ categoria: "mensageiro-resposta" }, "negar", { obs: "dados internos" }), { ok: true, corpo: { decisao: "negar", observacao: "dados internos" } });
});

test("the thread: follow-ups under the request they continue", () => {
  const f = fioDosPedidos([{ id: 1, chave: "a", pai: null }, { id: 2, chave: "b", pai: null }, { id: 3, chave: "c", pai: "a" }, { id: 4, chave: "d", pai: "c" }] as any);
  assert.deepEqual(f.map((x) => [x.id, x.nivel]), [[1, 0], [3, 1], [4, 2], [2, 0]]);
});

test("keyboard: no shortcut on Mensageiro cards, which need the person's choice or edit", async () => {
  const { teclasDoCartao, atalhoDecide } = await import("../ui/src/permissao-logica.ts");
  assert.equal(teclasDoCartao({ categoria: "mensageiro-resposta" }), "");
  assert.equal(atalhoDecide({ categoria: "mensageiro-pedido" }), false);
  assert.equal(atalhoDecide({ categoria: "harness" }), true);
});
