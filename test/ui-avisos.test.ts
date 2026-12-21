import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoDoEvento, avisoDoPedido, tituloComPendentes } from "../ui/src/avisos.ts";

test("pedido novo de permissão vira aviso; o resto não", () => {
  const a = avisoDoEvento({ tipo: "aprovacao", missao_id: "7", dados: { estado: "pendente", resumo: "quer rodar um comando: testes" }, missao_titulo: "Rodar os testes" } as any);
  assert.deepEqual(a, { titulo: "Missão 7 pede permissão", corpo: "quer rodar um comando: testes", destino: "#missao-7" });
  assert.equal(avisoDoEvento({ tipo: "aprovacao", missao_id: "7", dados: { estado: "aprovada" } } as any), null);
  assert.equal(avisoDoEvento({ tipo: "texto", missao_id: "7", dados: {} } as any), null);
});

test("título da aba mostra quantos esperam você", () => {
  assert.equal(tituloComPendentes("Atlas · Ponte", 2), "(2) Atlas · Ponte");
  assert.equal(tituloComPendentes("(2) Atlas · Ponte", 0), "Atlas · Ponte");
  assert.equal(tituloComPendentes("(2) Atlas · Ponte", 3), "(3) Atlas · Ponte");
});

test("cartão sem missão (pedido de um terminal) também avisa, e leva à Central", () => {
  assert.deepEqual(avisoDoPedido({ resumo: "Abrir uma missão no pacote Loja (loja) para Revisor (@revisor)?", terminal: "notebook", conta: "ana" }),
    { titulo: "O terminal notebook (conta ana) pede aprovação", corpo: "Abrir uma missão no pacote Loja (loja) para Revisor (@revisor)?", destino: "#ponte" });
});
