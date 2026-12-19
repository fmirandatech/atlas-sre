import { test } from "node:test";
import assert from "node:assert/strict";
import { esperaParaReconectar, precisaReabrir } from "../ui/src/transmissao-logica.ts";

test("transmissão: só reabre quando o navegador desistiu (CLOSED); espera dobra até 30 s", () => {
  assert.equal(precisaReabrir(2), true);   // EventSource.CLOSED
  assert.equal(precisaReabrir(0), false);  // CONNECTING: o próprio navegador tenta de novo
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(esperaParaReconectar), [1000, 2000, 4000, 8000, 16000, 30000, 30000]);
});
