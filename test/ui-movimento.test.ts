import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { decidirMovimento, parametrosDoFundo, mola, valorContado, amortecer, molaCss, type MovimentoDoTema, type EntradaDoMovimento } from "../ui/src/movimento-logica.ts";

const UI = join(dirname(fileURLToPath(import.meta.url)), "..", "ui", "src");

const PADRAO: MovimentoDoTema = { formas: { transicao: "suave" }, movimento: { fundo: "estrelas", intensidade: 0.5, entradaPaineis: true } };
const CONSOLE: MovimentoDoTema = { formas: { transicao: "varredura" }, movimento: { fundo: "nenhum", intensidade: 0.5, entradaPaineis: true } };
const base: EntradaDoMovimento = { tema: PADRAO, sistemaReduz: false, escolha: null, celular: false, webgl: true };

test("decidirMovimento: tema padrão, sem preferência: tudo ligado, com o fundo em 3D", () => {
  assert.deepEqual(decidirMovimento(base), { animar: true, rico: true, fundo: "estrelas", fundo3d: true, leve: false, entradaPaineis: true, intensidade: 0.5 });
});

test("decidirMovimento: reduzir movimento do sistema vence até a escolha 'ligado' da pessoa", () => {
  for (const escolha of [null, true, false]) {
    const d = decidirMovimento({ ...base, sistemaReduz: true, escolha });
    assert.equal(d.animar, false);
    assert.equal(d.rico, false);
    assert.equal(d.fundo3d, false, "o three.js nem é pedido");
    assert.equal(d.entradaPaineis, false);
    assert.equal(d.fundo, "estrelas", "o desenho do fundo fica, parado");
  }
});

test("decidirMovimento: a pessoa desliga o movimento", () => {
  const d = decidirMovimento({ ...base, escolha: false });
  assert.equal(d.animar, false);
  assert.equal(d.fundo3d, false);
  assert.equal(decidirMovimento({ ...base, escolha: true }).animar, true);
});

test("decidirMovimento: o Console de bordo não ganha fundo nem extras", () => {
  const d = decidirMovimento({ ...base, tema: CONSOLE });
  assert.equal(d.animar, true, "o que ele já tinha continua");
  assert.equal(d.rico, false);
  assert.equal(d.fundo, "nenhum");
  assert.equal(d.fundo3d, false);
});

test("decidirMovimento: sem WebGL, ou com intensidade zero, o fundo fica parado", () => {
  assert.equal(decidirMovimento({ ...base, webgl: false }).fundo3d, false);
  assert.equal(decidirMovimento({ ...base, tema: { ...PADRAO, movimento: { ...PADRAO.movimento, intensidade: 0 } } }).fundo3d, false);
  assert.equal(decidirMovimento({ ...base, tema: null }).fundo, "nenhum");
});

test("parametrosDoFundo: celular leve, densidade de pixels limitada, nebulosa só quando pedida", () => {
  const mesa = parametrosDoFundo({ fundo: "estrelas", leve: false, intensidade: 0.5 }, 3);
  const tel = parametrosDoFundo({ fundo: "nebulosa", leve: true, intensidade: 0.5 }, 3);
  assert.equal(mesa.pixelRatio, 1.5);
  assert.equal(tel.pixelRatio, 1);
  assert.ok(tel.estrelas < mesa.estrelas / 2);
  assert.equal(mesa.nebulosa, false);
  assert.equal(tel.nebulosa, true);
  assert.ok(parametrosDoFundo({ fundo: "estrelas", leve: false, intensidade: 1 }, 1).estrelas > mesa.estrelas);
  assert.equal(parametrosDoFundo({ fundo: "estrelas", leve: false, intensidade: 0.5 }, 1).pixelRatio, 1);
});

test("mola: começa em 0, termina em 1, sobe sempre e não passa do ponto", () => {
  assert.equal(mola(0), 0);
  assert.equal(mola(1), 1);
  let antes = 0;
  for (let i = 1; i <= 100; i++) {
    const v = mola(i / 100);
    assert.ok(v >= antes && v <= 1, `x=${i / 100}`);
    antes = v;
  }
  assert.ok(mola(0.3) > 0.5, "sai rápido");
});

test("valorContado: vai de um número ao outro e para exatamente no destino", () => {
  assert.equal(valorContado(0, 10, 0), 0);
  assert.equal(valorContado(0, 10, 650), 10);
  assert.equal(valorContado(0, 10, 9999), 10);
  assert.equal(valorContado(7, 7, 100), 7);
  const meio = valorContado(0, 10, 200);
  assert.ok(meio > 0 && meio < 10);
  assert.ok(valorContado(10, 2, 200) < 10, "conta para baixo também");
});

test("amortecer: chega perto do alvo sem depender da taxa de quadros", () => {
  let a = 0, b = 0;
  for (let i = 0; i < 60; i++) a = amortecer(a, 1, 1 / 60, 5);
  for (let i = 0; i < 30; i++) b = amortecer(b, 1, 1 / 30, 5);
  assert.ok(Math.abs(a - b) < 1e-9);
  assert.ok(a > 0.99 && a < 1);
  assert.equal(amortecer(0.3, 1, 0, 5), 0.3);
});

test("a curva de mola do CSS (movimento.css) é a mesma da conta", () => {
  const css = readFileSync(join(UI, "estilo", "movimento.css"), "utf8");
  const m = css.match(/--mola:\s*(linear\([^;]+\));/);
  assert.ok(m, "movimento.css declara --mola");
  assert.equal(m![1], molaCss());
});
