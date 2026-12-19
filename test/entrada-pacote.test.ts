import { test } from "node:test";
import assert from "node:assert/strict";
import { chamadaDaEntrada, guardaDaEntrada, origensProprias, injetarBase, contaDaEntrada } from "../src/dashboard/origem.ts";
import { comConta, contaAtual } from "../src/core/conta-atual.ts";

const SEG = "ab".repeat(32);
const ok = { "x-atlas-entrada": SEG };

test("chamadaDaEntrada: sem cabeçalho ou com segredo errado dá false", () => {
  assert.equal(chamadaDaEntrada(ok, SEG), true);
  assert.equal(chamadaDaEntrada({}, SEG), false);
  assert.equal(chamadaDaEntrada({ "x-atlas-entrada": "cd".repeat(32) }, SEG), false);
  assert.equal(chamadaDaEntrada(ok, null), false);
});

test("guarda: modo desligado deixa passar; ligado, página vai à entrada e API é recusada", () => {
  const des = { atras: false, segredo: null, entradaOrigem: "http://localhost:8780", id: "a" };
  assert.equal(guardaDaEntrada("GET", { accept: "text/html" }, des), "ok");
  const lig = { atras: true, segredo: SEG, entradaOrigem: "http://localhost:8780", id: "a" };
  assert.equal(guardaDaEntrada("GET", { ...ok }, lig), "ok");
  assert.deepEqual(guardaDaEntrada("GET", { accept: "text/html,application/xhtml+xml" }, lig), { redirecionar: "http://localhost:8780/a/" });
  assert.equal(guardaDaEntrada("GET", { accept: "application/json" }, lig), "recusar");
  assert.equal(guardaDaEntrada("POST", { accept: "text/html" }, lig), "recusar");
  // ligado sem o arquivo do segredo: fecha tudo
  assert.equal(guardaDaEntrada("GET", { ...ok }, { ...lig, segredo: null }), "recusar");
});

test("origensProprias acrescenta a origem da entrada", () => {
  const o = origensProprias(8788, "https://atlas.exemplo");
  assert.ok(o.has("http://127.0.0.1:8788") && o.has("http://localhost:8788") && o.has("https://atlas.exemplo"));
  assert.equal(origensProprias(8788).size, 2);
});

test("injetarBase põe a meta atlas-base só com base válida", () => {
  const html = `<head><meta name="atlas-core-porta" content="8789"></head>`;
  assert.match(injetarBase(html, "/a"), /<meta name="atlas-base" content="\/a">/);
  assert.equal(injetarBase(html, '/a"><script>'), html);
  assert.equal(injetarBase(html, undefined), html);
});

test("conta da entrada só vale com o segredo; contaAtual segue o pedido", async () => {
  assert.equal(contaDaEntrada({ ...ok, "x-atlas-conta": "ana" }, SEG), "ana");
  assert.equal(contaDaEntrada({ "x-atlas-conta": "ana" }, SEG), null);
  assert.equal(contaDaEntrada({ ...ok, "x-atlas-conta": "Ana Ruim" }, SEG), null);
  assert.equal(contaAtual(), null);
  await comConta("ana", async () => { await new Promise((r) => setTimeout(r, 5)); assert.equal(contaAtual(), "ana"); });
  assert.equal(contaAtual(), null);
});

test("registrarEvento grava a conta do pedido", async () => {
  const { registrarEvento } = await import("../src/core/eventos.ts");
  const vistos: any[][] = [];
  const q: any = async (_s: string, p: any[]) => { vistos.push(p); return []; };
  await comConta("ana", () => registrarEvento(q, 1, "texto", { a: 1 }));
  await registrarEvento(q, 2, "texto", {});
  assert.equal(vistos[0][4], "ana");
  assert.equal(vistos[1][4], null);
});

test("mesma origem pela entrada: sem Origin e com o segredo, o core dispensa o CORS; sem segredo, não", async () => {
  const { dispensaCors } = await import("../src/dashboard/origem.ts");
  assert.equal(dispensaCors({ ...ok }, SEG, true), true);
  assert.equal(dispensaCors({ ...ok, origin: "http://localhost:8780" }, SEG, true), false);
  assert.equal(dispensaCors({}, SEG, true), false);
  assert.equal(dispensaCors({ ...ok }, SEG, false), false);
});

test("origensProprias aceita várias origens da entrada (a principal e as extras)", () => {
  const o = origensProprias(8788, ["http://localhost:8780", "https://192.0.2.102:8443"]);
  assert.ok(o.has("http://localhost:8780") && o.has("https://192.0.2.102:8443") && o.has("http://127.0.0.1:8788"));
});
