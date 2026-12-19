import { test } from "node:test";
import assert from "node:assert/strict";
import { rotuloDaEntrega, velha } from "../ui/src/entregas-logica.ts";

test("rotuloDaEntrega: MR aberto, sem MR, sem MR com mudança pendente", () => {
  assert.equal(rotuloDaEntrega({ mr: { numero: 12, estado: "aberto" }, pendente: false, ramo: "atlas/4-x" }), "MR !12 aberto, esperando a sua revisão");
  assert.equal(rotuloDaEntrega({ mr: null, pendente: false, ramo: "atlas/4-x" }), "branch atlas/4-x, ainda sem MR");
  assert.equal(rotuloDaEntrega({ mr: null, pendente: true, ramo: "atlas/4-x" }), "branch atlas/4-x, com mudanças ainda não commitadas");
});

test("velha: 7 dias ou mais", () => {
  assert.equal(velha(6), false); assert.equal(velha(7), true); assert.equal(velha(null), false);
});
