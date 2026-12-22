import { test } from "node:test";
import assert from "node:assert/strict";
import { Rodadas } from "../src/core/rodadas.ts";

test("a run counts from opening to closing, once", () => {
  const r = new Rodadas();
  assert.equal(r.abrir(1), true); assert.equal(r.abrir(1), false);
  assert.equal(r.total, 1); assert.equal(r.tem(1), true);
  r.encerrar(1);
  assert.equal(r.total, 0); assert.equal(r.tem(1), false); assert.equal(r.abrir(1), true);
});

test("a stop asked at any moment of the run is remembered, and never leaks into the next one", () => {
  const r = new Rodadas();
  r.pararSeAberta(1); r.abrir(1);
  assert.equal(r.parada(1), false, "there was no run to stop");
  r.pararSeAberta(1);
  assert.equal(r.parada(1), true); assert.equal(r.parada(1), true);
  r.encerrar(1); r.abrir(1);
  assert.equal(r.parada(1), false);
});
