import { test } from "node:test";
import assert from "node:assert/strict";
import { inlineMd } from "../ui/src/md-inline.ts";

test("inlineMd: itálico com asterisco, inclusive colado em aspas", () => {
  assert.equal(inlineMd('Ex: *"cria um pacote"*.'), 'Ex: <em>&quot;cria um pacote&quot;</em>.');
  assert.equal(inlineMd("um *aviso* aqui"), "um <em>aviso</em> aqui");
});

test("inlineMd: negrito continua; asterisco solto e conta não viram itálico; código fica intacto", () => {
  assert.equal(inlineMd("**forte** e *leve*"), "<strong>forte</strong> e <em>leve</em>");
  assert.equal(inlineMd("2 * 3 * 4"), "2 * 3 * 4");
  assert.equal(inlineMd("rode `ls *.ts *.md`"), "rode <code>ls *.ts *.md</code>");
  assert.equal(inlineMd("snake_case_nome fica"), "snake_case_nome fica");
});

test("inlineMd: escapa html e mantém links", () => {
  assert.equal(inlineMd("<b>x</b> [doc](https://ex.com/a)"), '&lt;b&gt;x&lt;/b&gt; <a href="https://ex.com/a" target="_blank" rel="noreferrer">doc</a>');
});
