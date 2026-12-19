/** Regras de nome de cluster: o núcleo só conhece o neutro; a convenção de cada ambiente vem do pacote. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { REGRAS_NEUTRAS, regrasDoPacote, tecnologiaPeloNome, ambientePeloNome, nomeCurtoPeloNome, nomeComparavel } from "../src/core/regras-de-nome.ts";

const N = REGRAS_NEUTRAS;
// O exemplo de docs/PACOTES.md: um ambiente que escreve prd/hmg e usa o prefixo "kc-" nos clusters.
const P = regrasDoPacote({
  tecnologias: { k8s: ["kc-"], dados: ["fila"] },
  ambientes: { prod: ["prd"], staging: ["hmg"] },
  "ocultar-prefixos": ["kc-"],
  "comparar-sem-prefixos": ["coletor-"],
});

test("neutro: tecnologias de mercado e sufixos comuns; o resto cai em outros e aparece inteiro", () => {
  assert.equal(tecnologiaPeloNome("k8s-loja-prod", N), "k8s");
  assert.equal(tecnologiaPeloNome("swarm-ops", N), "swarm");
  assert.equal(tecnologiaPeloNome("redis-cache", N), "dados");
  assert.equal(tecnologiaPeloNome("kc-loja-prd", N), "outros");
  assert.equal(ambientePeloNome("k8s-loja-prod", N), "prod");
  assert.equal(ambientePeloNome("loja-prd", N), null);
  assert.equal(ambientePeloNome("dev", N), null, "um nome de uma parte só não diz o ambiente");
  assert.equal(nomeCurtoPeloNome("kc-loja-prd", N), "kc loja prd");
  assert.equal(nomeComparavel("kc-loja-prod", N), "kc-loja-prod");
});

test("pacote: acrescenta prefixos e sinônimos (nunca tira os neutros)", () => {
  assert.equal(tecnologiaPeloNome("kc-loja-prd", P), "k8s");
  assert.equal(tecnologiaPeloNome("k8s-loja-prod", P), "k8s");
  assert.equal(tecnologiaPeloNome("fila_pedidos", P), "dados");
  assert.equal(ambientePeloNome("loja-hmg", P), "staging");
  assert.equal(nomeCurtoPeloNome("kc-loja-prd", P), "loja");
  // Inventário e Grafana com nomes diferentes para o mesmo cluster.
  assert.equal(nomeComparavel("kc-loja-prod", P), nomeComparavel("coletor-loja-prd", P));
  assert.equal(nomeComparavel("loja-staging", P), nomeComparavel("loja-hmg", P));
  assert.notEqual(nomeComparavel("loja-prod", P), nomeComparavel("loja-hmg", P));
});

test("bloco ruim não derruba: valores estranhos são ignorados", () => {
  const r = regrasDoPacote({ tecnologias: { k8s: "kc-", outra: ["x-"] }, ambientes: { prod: ["PRD", "a b", "<x>", 3] }, "ocultar-prefixos": [".*"] });
  assert.deepEqual(r.tecnologias.k8s, N.tecnologias.k8s);
  assert.deepEqual(r.ambientes.prod, [...N.ambientes.prod, "prd", "3"]);
  assert.deepEqual(r.ocultar, N.ocultar);
  assert.deepEqual(regrasDoPacote(null), N);
  assert.deepEqual(regrasDoPacote("nomes"), N);
});

test("interface: as regras do pacote aberto chegam pelo /sobre e voltam ao neutro sem bloco", async () => {
  const { definirRegrasDeNome, regrasDeNome } = await import("../ui/src/nomes.ts");
  const { tecnologiaDe, nomeCurto } = await import("../ui/src/mapa/organizar.ts");
  definirRegrasDeNome(null);
  assert.equal(tecnologiaDe("kc-loja-prd"), "outros");
  assert.equal(ambientePeloNome("loja-hmg", regrasDeNome()), null);
  definirRegrasDeNome({ tecnologias: { k8s: ["kc-"] }, ambientes: { staging: ["hmg"] }, "ocultar-prefixos": ["kc-"], "comparar-sem-prefixos": ["coletor-"] });
  assert.equal(tecnologiaDe("kc-loja-hmg"), "k8s");
  assert.equal(nomeCurto("kc-loja-hmg"), "loja");
  assert.equal(nomeComparavel("coletor-loja-hmg", regrasDeNome()), nomeComparavel("loja-staging", regrasDeNome()));
  definirRegrasDeNome(null);
  assert.deepEqual(regrasDeNome(), N);
});
