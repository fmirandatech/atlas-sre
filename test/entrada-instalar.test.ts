import { test } from "node:test";
import assert from "node:assert/strict";
import { entradaEnvPadrao } from "../src/instalar-units.ts";
import { sqlDoPacote, alvoDoProvisionamento } from "../src/provisionar.ts";

test("entrada.env padrão: origem local", () => {
  assert.match(entradaEnvPadrao(), /^ATLAS_ENTRADA_ORIGEM=http:\/\/localhost:8780$/m);
});

test("provisionar a entrada: banco e papel atlas_entrada, schema da entrada", () => {
  const s = sqlDoPacote("entrada", "atlas_entrada", "ab".repeat(32));
  assert.match(s.papel[0], /CREATE ROLE "atlas_entrada"/);
  assert.deepEqual(alvoDoProvisionamento("entrada", () => { throw new Error("não lê o registro"); }), { id: "entrada", banco: "atlas_entrada", schema: "entrada" });
  assert.deepEqual(alvoDoProvisionamento("a", () => ({ id: "a", banco: "atlas_a" })), { id: "a", banco: "atlas_a", schema: "pacote" });
});
