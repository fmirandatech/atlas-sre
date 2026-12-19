import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { valorEm, preencher, jsonDaFerramenta, lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { MAPA_YAML, pastaComMapa } from "./fixtures/mapa-chamados.ts";

test("valorEm: caminho aninhado, índice e ausente", () => {
  const o = { a: { b: [{ c: 1 }] } };
  assert.equal(valorEm(o, "a.b.0.c"), 1);
  assert.equal(valorEm(o, "a.x.c"), undefined);
  assert.equal(valorEm(null, "a"), undefined);
});

test("preencher troca {nome} em objetos e listas", () => {
  assert.deepEqual(preencher({ a: "{x}-{y}", b: ["{x}"], c: 3 }, { x: "1", y: "2" }), { a: "1-2", b: ["1"], c: 3 });
});

test("jsonDaFerramenta: texto não JSON dá null", () => {
  assert.equal(jsonDaFerramenta("erro: caiu"), null);
  assert.deepEqual(jsonDaFerramenta('{"a":1}'), { a: 1 });
});

test("lerMapaChamados: sem bloco null; completo; incompleto e inválido lançam", () => {
  const vazio = mkdtempSync(join(tmpdir(), "mapa-")); mkdirSync(join(vazio, ".atlas"));
  writeFileSync(join(vazio, ".atlas", "pacote.yaml"), "nome: X\n");
  assert.equal(lerMapaChamados(vazio), null);
  const m = lerMapaChamados(pastaComMapa())!;
  assert.equal(m.meus.ferramenta, "falso/buscar");
  assert.deepEqual(m.prefixos, ["PROJ"]);
  assert.throws(() => lerMapaChamados(pastaComMapa(MAPA_YAML.replace("ferramenta: falso/buscar", "outra: x"))), /meus\.ferramenta/);
  assert.throws(() => lerMapaChamados(pastaComMapa(MAPA_YAML.replace("falso/quem_sou", "quem_sou"))), /servidor\/ferramenta/);
  assert.throws(() => lerMapaChamados(pastaComMapa(MAPA_YAML.replace('automacao: "robo|bot"', 'automacao: "("'))), /bola\.automacao/);
});

test("url precisa ser http(s)", () => {
  assert.throws(() => lerMapaChamados(pastaComMapa(MAPA_YAML.replace("url: https://chamados.exemplo/browse/{chave}", "url: javascript:alert('{chave}')"))), /url/);
});
