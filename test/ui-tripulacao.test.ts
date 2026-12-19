import { test } from "node:test";
import assert from "node:assert/strict";
import { brasao, mencao, rotuloEstado, iniciais } from "../ui/src/tripulacao.ts";

test("brasão: SVG original, determinístico, com as iniciais e sem nada executável", () => {
  const a = brasao("Revisor de MR", "#7aa2f7"), b = brasao("Revisor de MR", "#7aa2f7");
  assert.equal(a, b);
  assert.match(a, /^data:image\/svg\+xml,/);
  const svg = decodeURIComponent(a.slice("data:image/svg+xml,".length));
  assert.match(svg, /<svg[^>]+xmlns/);
  assert.match(svg, />RM</);
  assert.doesNotMatch(svg, /<script|on[a-z]+=|javascript:/i);
  assert.notEqual(brasao("Vigia", null), brasao("Plantão", null));
  assert.doesNotMatch(decodeURIComponent(brasao('<x onload="y">', "red;}")), /onload|<x/);
});

test("iniciais", () => {
  assert.equal(iniciais("Atlas"), "A");
  assert.equal(iniciais("Revisor de MR"), "RM");
  assert.equal(iniciais("vigia-pipeline"), "VP");
});

test("menção: @id no começo escolhe o agente; id desconhecido não", () => {
  assert.deepEqual(mencao("@revisor olha o MR 12", ["atlas", "revisor"]), { agente: "revisor", texto: "olha o MR 12" });
  assert.equal(mencao("@ninguem oi", ["atlas"]), null);
  assert.equal(mencao("olha @revisor", ["revisor"]), null);
});

test("rótulo do estado", () => {
  assert.equal(rotuloEstado({ estado: "livre" }), "livre");
  assert.equal(rotuloEstado({ estado: "trabalhando", missao: 12 }), "trabalhando na missão 12");
  assert.equal(rotuloEstado({ estado: "esperando", missao: 3 }), "esperando você (missão 3)");
});
