/** Anexos das missões: tipo pelos bytes, corte de texto, blocos da mensagem e caminho seguro. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectarTipo, cortarTexto, blocosClaude, textoComAnexos, listaDeAnexos, caminhoDoAnexo, nomeLimpo, AnexoInvalido, PASTA_ANEXOS } from "../src/core/anexos.ts";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const pdf = Buffer.from("%PDF-1.7\n...");
const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]);
const exe = Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);

test("tipo pelos primeiros bytes", () => {
  assert.equal(detectarTipo("print.png", png).categoria, "imagem");
  assert.equal(detectarTipo("foto", jpg).mime, "image/jpeg");
  assert.equal(detectarTipo("doc.pdf", pdf).categoria, "pdf");
  assert.equal(detectarTipo("custos.xlsx", zip).categoria, "planilha");
  assert.equal(detectarTipo("dados.csv", Buffer.from("a,b\n1,2\n")).categoria, "planilha");
  assert.equal(detectarTipo("app.log", Buffer.from("linha 1\nlinha 2\n")).categoria, "texto");
});

test("recusa executável disfarçado e zip que não é planilha", () => {
  assert.throws(() => detectarTipo("print.png", exe), AnexoInvalido);
  assert.throws(() => detectarTipo("coisa.zip", zip), AnexoInvalido);
  assert.throws(() => detectarTipo("script.exe", Buffer.from("texto")), AnexoInvalido);
});

test("corta texto longo e avisa", () => {
  const t = Array.from({ length: 1000 }, (_, i) => `linha ${i}`).join("\n");
  const c = cortarTexto(t, 100);
  assert.ok(c.length < t.length);
  assert.match(c, /\(cortado: \d+ de 1000 linhas; use a ferramenta ler_anexo/);
  assert.equal(cortarTexto("curto"), "curto");
});

test("blocos para o Claude: texto, imagem, pdf e texto de planilha", () => {
  const b = blocosClaude("pedido", [
    { tipo: "imagem", nome: "p.png", mime: "image/png", base64: "AAA" },
    { tipo: "pdf", nome: "d.pdf", base64: "BBB", texto: null },
    { tipo: "texto", nome: "c.xlsx", texto: "## Aba: A\na,b", resumo: "planilha, 1 aba" },
  ]) as any[];
  assert.equal(b[0].type, "text");
  assert.deepEqual(b[1], { type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } });
  assert.equal(b[2].type, "document");
  assert.match(b[3].text, /^### Anexo: c\.xlsx \(planilha, 1 aba\)\n## Aba: A/);
  assert.equal(blocosClaude("só texto", []), "só texto");
});

test("motor sem imagem recebe aviso e o texto dos outros", () => {
  const t = textoComAnexos("pedido", [{ tipo: "imagem", nome: "p.png", mime: "image/png", base64: "x" }, { tipo: "pdf", nome: "d.pdf", base64: "y", texto: "conteúdo" }]);
  assert.match(t, /este motor não lê imagens/);
  assert.match(t, /d\.pdf \(PDF, texto extraído\)\nconteúdo/);
});

test("lista de anexos no texto", () => {
  assert.equal(listaDeAnexos([]), "");
  assert.match(listaDeAnexos([{ id: "u1", nome: "c.xlsx", resumo: "planilha, 2 abas", tipo: "x" }]), /- c\.xlsx \(planilha, 2 abas\) \[id u1\]/);
});

test("caminho preso a state/anexos e nome limpo", () => {
  assert.ok(caminhoDoAnexo("123e4567-e89b-12d3-a456-426614174000", "png").startsWith(PASTA_ANEXOS));
  assert.throws(() => caminhoDoAnexo("../../etc/passwd", "png"), AnexoInvalido);
  assert.throws(() => caminhoDoAnexo("123e4567-e89b-12d3-a456-426614174000", "p/ng"), AnexoInvalido);
  assert.equal(nomeLimpo("../../x/y.png"), "x_y.png");
  assert.equal(nomeLimpo("print 1.png"), "print 1.png");
});
