import { test } from "node:test";
import assert from "node:assert/strict";
import { credencialDoBanco } from "../src/config.ts";

const comuns = { ATLAS_DB_USER: "superusuario", ATLAS_DB_PASSWORD: "senha-comum", BOMDIA_DB_PASSWORD: "outra" };

test("instância usa só a credencial do pacote, mesmo com a comum disponível", () => {
  const c = credencialDoBanco({ id: "cliente-a", banco: "atlas_cliente_a" }, { doPacote: { ATLAS_DB_USER: "atlas_cliente_a", ATLAS_DB_PASSWORD: "p" }, comuns });
  assert.deepEqual(c, { user: "atlas_cliente_a", password: "p" });
});

test("instância sem o arquivo do pacote não sobe e diz o que fazer", () => {
  assert.throws(() => credencialDoBanco({ id: "cliente-a", banco: "atlas_cliente_a" }, { doPacote: null, comuns }),
    /secrets-cliente-a\.env.*provisionar\.ts cliente-a/s);
});

test("fora de instância, o comportamento de antes", () => {
  assert.deepEqual(credencialDoBanco(null, { doPacote: null, comuns }), { user: "superusuario", password: "senha-comum" });
  assert.deepEqual(credencialDoBanco(null, { doPacote: null, comuns: { BOMDIA_DB_PASSWORD: "b" } }), { user: "atlas", password: "b" });
});
