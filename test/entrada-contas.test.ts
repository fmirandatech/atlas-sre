import { test } from "node:test";
import assert from "node:assert/strict";
import { hashSenha, conferirSenha, validarSenha, Tentativas, ipDoPedido } from "../src/entrada/contas.ts";

test("senha: confere a certa, erra a errada; sal diferente a cada hash", async () => {
  const h = await hashSenha("uma senha bem longa");
  assert.match(h, /^scrypt\$16384\$8\$1\$/);
  assert.equal(await conferirSenha("uma senha bem longa", h), true);
  assert.equal(await conferirSenha("outra senha qualquer", h), false);
  assert.notEqual(await hashSenha("uma senha bem longa"), h);
  assert.equal(await conferirSenha("x", "lixo"), false);
});

test("validarSenha exige 12 caracteres", () => {
  assert.ok(validarSenha("curta"));
  assert.equal(validarSenha("doze caracts"), null);
});

test("tentativas: 5 erros bloqueiam por 15 min", () => {
  const t = new Tentativas();
  const t0 = 1_000_000;
  for (let i = 0; i < 4; i++) t.registrarErro("conta:ana", t0 + i);
  assert.equal(t.bloqueado("conta:ana", t0 + 10), false);
  t.registrarErro("conta:ana", t0 + 20);
  assert.equal(t.bloqueado("conta:ana", t0 + 30), true);
  assert.equal(t.bloqueado("conta:bia", t0 + 30), false);
  assert.equal(t.bloqueado("conta:ana", t0 + 20 + 15 * 60_000 + 1), false);
});

test("ipDoPedido só lê o X-Forwarded-For com proxy confiável", () => {
  const req: any = { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" }, socket: { remoteAddress: "127.0.0.1" } };
  assert.equal(ipDoPedido(req, false), "127.0.0.1");
  assert.equal(ipDoPedido(req, true), "10.0.0.1");
});

test("ipDoPedido usa o endereço que o proxy acrescentou (o último), não o que o cliente pode inventar (o primeiro)", () => {
  const forjado: any = { headers: { "x-forwarded-for": "198.51.100.77, 203.0.113.9" }, socket: { remoteAddress: "192.0.2.10" } };
  assert.equal(ipDoPedido(forjado, true), "203.0.113.9");
  assert.equal(ipDoPedido({ headers: { "x-forwarded-for": " 203.0.113.9 " }, socket: {} } as any, true), "203.0.113.9");
  assert.equal(ipDoPedido({ headers: { "x-forwarded-for": "198.51.100.77, " }, socket: { remoteAddress: "192.0.2.10" } } as any, true), "192.0.2.10");
  assert.equal(ipDoPedido({ headers: {}, socket: { remoteAddress: "::1" } } as any, true), "::1");
});
