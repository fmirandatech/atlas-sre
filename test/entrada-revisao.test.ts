import { test } from "node:test";
import assert from "node:assert/strict";
import { soAdmin } from "../src/entrada/rotear.ts";
import { origensDaEntrada } from "../src/entrada/server.ts";
import { pacotesVisiveis } from "../src/dashboard/origem.ts";
import { comConta, contaAtual, semConta } from "../src/core/conta-atual.ts";

test("I1: escrita em /config do core e /config/pacotes são só do admin", () => {
  assert.equal(soAdmin("POST", "/config/pacote"), true);
  assert.equal(soAdmin("POST", "/config/automatico"), true);
  assert.equal(soAdmin("POST", "/config/estacoes/x/agenda"), true);
  assert.equal(soAdmin("GET", "/config/pacotes"), true);
  assert.equal(soAdmin("GET", "/config/pacotes?x=1"), true);
  assert.equal(soAdmin("GET", "/config/atlas"), false);
  assert.equal(soAdmin("POST", "/missoes"), false);
  assert.equal(soAdmin("POST", "/configuracoes"), false);
});

test("I2: semConta corta a conta do pedido (a fila de missões não herda quem pediu)", async () => {
  await comConta("ana", async () => {
    assert.equal(contaAtual(), "ana");
    await semConta(async () => { await new Promise((r) => setTimeout(r, 2)); assert.equal(contaAtual(), null); });
  });
});

test("M5: atrás da entrada, a Ponte de um pacote só lista ele mesmo", () => {
  const regs: any[] = [{ id: "a", nome: "A", porta_web: 1, porta_core: 2 }, { id: "b", nome: "B", porta_web: 3, porta_core: 4 }];
  assert.deepEqual(pacotesVisiveis(regs, "a", true).map((p) => p.id), ["a"]);
  assert.deepEqual(pacotesVisiveis(regs, "a", false).map((p) => p.id), ["a", "b"]);
});

test("M7: entrada local aceita localhost e 127.0.0.1 na mesma porta", () => {
  const o = origensDaEntrada("http://localhost:8780", "127.0.0.1", 8780);
  assert.ok(o.has("http://localhost:8780") && o.has("http://127.0.0.1:8780"));
  assert.equal(origensDaEntrada("https://atlas.exemplo", "127.0.0.1", 8780).size, 3);
  assert.equal(origensDaEntrada("https://atlas.exemplo", "0.0.0.0", 8780).size, 1);
});

test("origens extras (rede local atrás do Caddy): entram na lista; só https ou loopback são aceitas", async () => {
  const { origensExtras, cookieSeguro } = await import("../src/entrada/server.ts");
  assert.deepEqual(origensExtras(" https://192.0.2.102:8443/ , http://mal.exemplo, http://localhost:9, ,https://x.lan"), ["https://192.0.2.102:8443", "http://localhost:9", "https://x.lan"]);
  assert.deepEqual(origensExtras(undefined), []);
  const o = origensDaEntrada("http://localhost:8780", "127.0.0.1", 8780, ["https://192.0.2.102:8443"]);
  assert.ok(o.has("http://localhost:8780") && o.has("https://192.0.2.102:8443"));
  // Cookie com Secure: origem principal em https, ou o pedido chegou em https pelo proxy confiável.
  assert.equal(cookieSeguro("http://localhost:8780", true, "https"), true);
  assert.equal(cookieSeguro("http://localhost:8780", false, "https"), false, "sem proxy confiável o cabeçalho é ignorado");
  assert.equal(cookieSeguro("http://localhost:8780", true, undefined), false);
  assert.equal(cookieSeguro("https://atlas.exemplo", false, undefined), true);
});
