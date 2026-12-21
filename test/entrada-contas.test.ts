import { test } from "node:test";
import assert from "node:assert/strict";
import { hashSenha, conferirSenha, validarSenha, Tentativas, ipDoPedido, proxiesConfiaveis, avisoDoProxy } from "../src/entrada/contas.ts";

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
  assert.equal(ipDoPedido(req, null), "127.0.0.1");
  assert.equal(ipDoPedido(req, proxiesConfiaveis("1")), "10.0.0.1");
});

test("ipDoPedido usa o endereço que o proxy acrescentou (o último), não o que o cliente pode inventar (o primeiro)", () => {
  const confia = proxiesConfiaveis("192.0.2.10");
  const forjado: any = { headers: { "x-forwarded-for": "198.51.100.77, 203.0.113.9" }, socket: { remoteAddress: "192.0.2.10" } };
  assert.equal(ipDoPedido(forjado, confia), "203.0.113.9");
  assert.equal(ipDoPedido({ headers: { "x-forwarded-for": " 203.0.113.9 " }, socket: { remoteAddress: "127.0.0.1" } } as any, confia), "203.0.113.9");
  assert.equal(ipDoPedido({ headers: { "x-forwarded-for": "198.51.100.77, " }, socket: { remoteAddress: "192.0.2.10" } } as any, confia), "192.0.2.10");
  assert.equal(ipDoPedido({ headers: {}, socket: { remoteAddress: "::1" } } as any, confia), "::1");
});

test("ipDoPedido ignora o X-Forwarded-For de quem não é o proxy, mesmo com proxy configurado (issue #19)", () => {
  const confia = proxiesConfiaveis("192.0.2.10");
  const direto: any = { headers: { "x-forwarded-for": "198.51.100.77" }, socket: { remoteAddress: "192.0.2.99" } };
  assert.equal(ipDoPedido(direto, confia), "192.0.2.99");
  assert.equal(ipDoPedido({ ...direto, socket: {} }, confia), "");
});

test("proxiesConfiaveis: 1 é a própria máquina; a lista acrescenta endereços e faixas; vazio ou 0 é nenhum", () => {
  assert.equal(proxiesConfiaveis(undefined), null);
  assert.equal(proxiesConfiaveis(""), null);
  assert.equal(proxiesConfiaveis("0"), null);
  const maquina = proxiesConfiaveis("1")!;
  for (const a of ["127.0.0.1", "127.0.0.53", "::1", "::ffff:127.0.0.1"]) assert.equal(maquina(a), true, a);
  for (const a of ["192.0.2.10", "::ffff:192.0.2.10", "2001:db8::1", "", undefined, "lixo"]) assert.equal(maquina(a), false, String(a));
  const lista = proxiesConfiaveis(" 192.0.2.10 , 198.51.100.0/24,2001:db8::/32 ")!;
  for (const a of ["127.0.0.1", "::1", "192.0.2.10", "::ffff:192.0.2.10", "198.51.100.7", "2001:db8::5"]) assert.equal(lista(a), true, a);
  for (const a of ["192.0.2.11", "198.51.101.7", "2001:db9::5", "10.0.0.1"]) assert.equal(lista(a), false, a);
});

test("proxiesConfiaveis: um valor que não é endereço nem faixa impede a partida, com o que corrigir", () => {
  for (const v of ["sim", "192.0.2.300", "192.0.2.0/33", "2001:db8::/129", "192.0.2.10,,"]) {
    assert.throws(() => proxiesConfiaveis(v), /ATLAS_ENTRADA_PROXY_CONFIAVEL/, v);
  }
});

test("avisoDoProxy: entrada aberta à rede confiando só na própria máquina avisa para pôr o endereço do proxy", () => {
  assert.match(avisoDoProxy("192.0.2.28", "1") ?? "", /ATLAS_ENTRADA_PROXY_CONFIAVEL=<endereço do proxy>/);
  assert.equal(avisoDoProxy("127.0.0.1", "1"), null);
  assert.equal(avisoDoProxy("127.0.0.1,::1", "1"), null);
  assert.match(avisoDoProxy("127.0.0.1,192.0.2.28", "1") ?? "", /192\.0\.2\.28/);
  assert.equal(avisoDoProxy("192.0.2.28", "192.0.2.10"), null);
  assert.equal(avisoDoProxy("192.0.2.28", undefined), null);
});
