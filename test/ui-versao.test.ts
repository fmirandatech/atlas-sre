/** The progress of an update on screen. Pure. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { emAndamento, passosDe, podeCancelar, recente, respostaDaBusca } from "../ui/src/versao-logica.ts";

test("each step is done, current or to come", () => {
  assert.deepEqual(passosDe("preparando").map((p) => p.situacao), ["feito", "feito", "agora", "falta", "falta", "falta"]);
  assert.deepEqual(passosDe("pronto").map((p) => p.situacao), Array(6).fill("feito"));
});
test("waiting for missions is a step only when it happens", () => {
  assert.ok(!passosDe("baixando").some((p) => p.id === "esperando"));
  assert.equal(passosDe("esperando").find((p) => p.id === "esperando")!.situacao, "agora");
});
test("in progress, and until when it can be cancelled", () => {
  for (const f of ["conferindo", "baixando", "preparando", "esperando"] as const) { assert.ok(emAndamento(f)); assert.ok(podeCancelar(f)); }
  for (const f of ["copiando", "trocando", "testando", "voltando"] as const) { assert.ok(emAndamento(f)); assert.ok(!podeCancelar(f)); }
  for (const f of ["pronto", "falhou", "voltou", "ajuda"] as const) assert.ok(!emAndamento(f));
});
test("a result is news for a day", () => {
  const agora = Date.parse("2027-01-02T00:00:00Z");
  assert.ok(recente("2027-01-01T12:00:00Z", agora)); assert.ok(!recente("2026-12-31T12:00:00Z", agora));
});
test("every check answers: up to date, found one, or could not check", () => {
  assert.equal(respostaDaBusca({ nova: null, erro: null }), "em-dia");
  assert.equal(respostaDaBusca({ nova: { versao: "0.2.0" }, erro: null }), "achou");
  // The list kept from before may still have a version: what matters here is that this check failed.
  assert.equal(respostaDaBusca({ nova: { versao: "0.2.0" }, erro: "sem rede" }), "falhou");
  assert.equal(respostaDaBusca({ nova: null, erro: "sem rede" }), "falhou");
});
