/** Gestos do mapa estelar: clique só sem arrasto, e no toque o primeiro mostra e o segundo abre. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIMIAR_ARRASTO, foiClique, decidirToque, chaveDoAstro, convite, legendaDoMapa } from "../ui/src/mapa/gesto.ts";

test("clique: vale só se o ponteiro andou menos de 8 px entre apertar e soltar", () => {
  assert.equal(LIMIAR_ARRASTO, 8);
  assert.equal(foiClique({ x: 10, y: 10 }, { x: 10, y: 10 }), true);
  assert.equal(foiClique({ x: 10, y: 10 }, { x: 15, y: 15 }), true); // ~7,07 px
  assert.equal(foiClique({ x: 10, y: 10 }, { x: 18, y: 10 }), false); // 8 px já é arrasto
  assert.equal(foiClique({ x: 0, y: 0 }, { x: 0, y: 40 }), false); // rolagem
  assert.equal(foiClique(null, { x: 0, y: 0 }), false); // sem o início, não sabemos: não navega
});

test("mouse e caneta: abrem direto, sem passo de prévia", () => {
  assert.deepEqual(decidirToque(null, "galaxia:prd", "mouse"), { acao: "abrir", mostrado: null });
  assert.deepEqual(decidirToque("galaxia:prd", "galaxia:prd", "pen"), { acao: "abrir", mostrado: null });
});

test("toque: o primeiro mostra os dados, o segundo no mesmo astro abre", () => {
  const um = decidirToque(null, "host:web01", "touch");
  assert.deepEqual(um, { acao: "mostrar", mostrado: "host:web01" });
  assert.deepEqual(decidirToque(um.mostrado, "host:web01", "touch"), { acao: "abrir", mostrado: null });
});

test("toque: em outro astro troca o que está mostrado; no vazio, esconde", () => {
  assert.deepEqual(decidirToque("host:web01", "host:web02", "touch"), { acao: "mostrar", mostrado: "host:web02" });
  assert.deepEqual(decidirToque("host:web01", null, "touch"), { acao: "esconder", mostrado: null });
  assert.deepEqual(decidirToque(null, null, "mouse"), { acao: "nada", mostrado: null });
});

test("chave do astro: tipo e identidade, para reconhecer o segundo toque", () => {
  assert.equal(chaveDoAstro({ tipo: "galaxia", g: { chave: "k8s|prd" } }), "galaxia:k8s|prd");
  assert.equal(chaveDoAstro({ tipo: "cluster", c: { cluster: "c1" } }), "cluster:c1");
  assert.equal(chaveDoAstro({ tipo: "host", h: { hostname: "web01" } }), "host:web01");
  assert.equal(chaveDoAstro({ tipo: "missao", missao: { id: 7 } }), "missao:7");
  assert.equal(chaveDoAstro(undefined), null);
  assert.equal(chaveDoAstro({ tipo: "estrela" }), null);
});

test("convite da dica: clique no mouse, toque de novo no toque", () => {
  assert.equal(convite("galaxia", false), "clique para entrar");
  assert.equal(convite("galaxia", true), "toque de novo para entrar");
  assert.equal(convite("cluster", false), "clique para ver os hosts");
  assert.equal(convite("cluster", true), "toque de novo para ver os hosts");
  assert.equal(convite("host", false), "");
  assert.equal(convite("host", true), "toque de novo para abrir a ficha");
  assert.equal(convite("missao", true), "toque de novo para abrir a missão");
});

test("legenda: sem 'passe o mouse' nem Esc no toque", () => {
  assert.match(legendaDoMapa("universo", false), /clique numa galáxia para entrar/);
  assert.match(legendaDoMapa("galaxia", false), /clique num cluster para ver os hosts · Esc volta/);
  assert.match(legendaDoMapa("cluster", false), /passe o mouse num host para as medidas · Esc volta/);
  for (const n of ["universo", "galaxia", "cluster"] as const) {
    const t = legendaDoMapa(n, true);
    assert.doesNotMatch(t, /mouse|clique|Esc/);
    assert.match(t, /toque/);
  }
  assert.match(legendaDoMapa("cluster", true), /toque num host para as medidas, e de novo para abrir a ficha/);
});
