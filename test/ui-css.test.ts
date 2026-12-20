import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Os cortes de largura da Ponte (iguais a CORTES em ui/src/layout-logica.ts), sempre com min-width.
const UI = join(dirname(fileURLToPath(import.meta.url)), "..", "ui", "src");
const CORTES = [600, 1200, 1920, 2560];

function arquivosCss(): string[] {
  const out = [join(UI, "estilo.css")];
  const pasta = join(UI, "estilo");
  if (existsSync(pasta)) for (const f of readdirSync(pasta).sort()) if (f.endsWith(".css")) out.push(join(pasta, f));
  return out;
}

/** Cada @media do CSS, com o arquivo e a linha. */
function medias(): Array<{ arquivo: string; linha: number; consulta: string }> {
  const out: Array<{ arquivo: string; linha: number; consulta: string }> = [];
  for (const arquivo of arquivosCss()) {
    const texto = readFileSync(arquivo, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
    for (const m of texto.matchAll(/@media\s+([^{]+)\{/g)) {
      out.push({ arquivo: arquivo.slice(UI.length + 1), linha: texto.slice(0, m.index).split("\n").length, consulta: m[1].trim() });
    }
  }
  return out;
}

/** Problemas de uma consulta: largura só por min-width e só nos cortes; altura e o resto valem. */
function problemasDaConsulta(q: string): string[] {
  const p: string[] = [];
  if (/max-width/.test(q)) p.push("max-width (escreva do menor para o maior, com min-width)");
  if (/\(\s*width\s*[<>=]|[<>=]\s*width\s*\)/.test(q)) p.push("sintaxe de intervalo em width (use min-width)");
  for (const m of q.matchAll(/min-width\s*:\s*([\d.]+)(px|em|rem)?/g)) {
    const px = m[2] === "em" || m[2] === "rem" ? Number(m[1]) * 16 : Number(m[1]);
    if (!CORTES.includes(px)) p.push(`min-width: ${m[1]}${m[2] ?? ""} fora dos cortes ${CORTES.join("/")}`);
  }
  return p;
}

test("problemasDaConsulta: aceita os cortes e as consultas que não são de largura", () => {
  assert.deepEqual(problemasDaConsulta("(min-width: 600px)"), []);
  assert.deepEqual(problemasDaConsulta("(min-width: 2560px)"), []);
  assert.deepEqual(problemasDaConsulta("(pointer: coarse)"), []);
  assert.deepEqual(problemasDaConsulta("(hover: hover)"), []);
  assert.deepEqual(problemasDaConsulta("(prefers-reduced-motion: reduce)"), []);
  assert.deepEqual(problemasDaConsulta("(min-width: 1200px) and (pointer: fine)"), []);
});

test("problemasDaConsulta: recusa max-width, intervalo e cortes soltos", () => {
  assert.equal(problemasDaConsulta("(max-width: 760px)").length, 1);
  assert.equal(problemasDaConsulta("(min-width: 700px)").length, 1);
  assert.equal(problemasDaConsulta("(width < 600px)").length, 1);
  assert.equal(problemasDaConsulta("(min-width: 50em)").length, 1);
  assert.deepEqual(problemasDaConsulta("(min-width: 37.5em)"), []);
});

test("CSS da Ponte: toda @media de largura usa min-width nos cortes 600/1200/1920/2560", () => {
  const erros = medias().flatMap((m) => problemasDaConsulta(m.consulta).map((p) => `${m.arquivo}:${m.linha} ${m.consulta}: ${p}`));
  assert.deepEqual(erros, []);
});

test("estilo.css só junta os arquivos de estilo/, na ordem da cascata", () => {
  const texto = readFileSync(join(UI, "estilo.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const linhas = texto.split("\n").map((l) => l.trim()).filter(Boolean);
  assert.ok(linhas.length > 0);
  for (const l of linhas) assert.match(l, /^@import\s+"[^"]+";$/, `linha que não é @import: ${l}`);
  const locais = linhas.map((l) => l.match(/"(.+)"/)![1]).filter((c) => c.startsWith("./estilo/"));
  assert.deepEqual(locais, ["base", "casca", "paineis", "alertas", "missoes", "conversa", "estacoes", "config", "frota", "temas", "movimento"].map((n) => `./estilo/${n}.css`));
});

test("sem zoom geral: nada de --escala nem zoom no CSS e no código da Ponte", () => {
  for (const arquivo of arquivosCss()) {
    const t = readFileSync(arquivo, "utf8");
    assert.doesNotMatch(t, /--escala/, arquivo);
    assert.doesNotMatch(t, /(^|[;{\s])zoom\s*:/, arquivo);
  }
  assert.doesNotMatch(readFileSync(join(UI, "main.tsx"), "utf8"), /--escala|useEscala/);
});

// O seletor de pacote (com o "Sair") abre dentro do bloco da marca e desce por cima do menu lateral:
// se o bloco, ou a barra em volta dele, corta o que passa da borda, a lista some.
test("seletor de pacote: o bloco da marca e a barra alta não cortam a lista aberta", () => {
  const cortam: string[] = [];
  for (const arquivo of arquivosCss()) {
    const texto = readFileSync(arquivo, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, seletores, corpo] of texto.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const doBloco = seletores.split(",").some((s) => /\.(titulo-ponte|barra-alta|seletor-pacote)$/.test(s.trim()));
      if (doBloco && /(?:^|[;\s])(?:overflow(?:-[xy])?\s*:\s*(?!visible)|contain\s*:\s*(?!none)|clip-path\s*:\s*(?!none))/.test(corpo)) {
        cortam.push(`${arquivo.slice(UI.length + 1)}: ${seletores.trim()}`);
      }
    }
  }
  assert.deepEqual(cortam, []);
});

/** As regras de um CSS que citam `classe`, com a @media de cada uma ("" fora de @media). */
function regrasDe(texto: string, classe: string): Array<{ media: string; seletor: string; corpo: string }> {
  const out: Array<{ media: string; seletor: string; corpo: string }> = [];
  const ler = (css: string, media: string) => {
    for (const [, seletor, corpo] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (seletor.includes(classe)) out.push({ media, seletor: seletor.trim(), corpo });
  };
  const limpo = texto.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocos = /@media\s+([^{]+)\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g;
  for (const [, media, dentro] of limpo.matchAll(blocos)) ler(dentro, media.trim());
  ler(limpo.replace(blocos, ""), "");
  return out;
}

// Missões: uma rolagem só, a da página. Com a caixa presa no topo, ela cobre a lista em tela baixa
// (celular deitado, janela baixa). A lista só rola por dentro em tela larga E alta, onde as duas cabem.
test("Missões: a caixa de nova missão não gruda e a lista só rola por dentro em tela larga e alta", () => {
  const css = readFileSync(join(UI, "estilo", "missoes.css"), "utf8");
  for (const r of regrasDe(css, ".missoes-comando")) assert.doesNotMatch(r.corpo, /position\s*:\s*(sticky|fixed)/, `${r.media} ${r.seletor}`);
  // Altura descontada da tela em px não acompanha o tamanho da caixa: o espaço que sobra é do flex.
  for (const r of regrasDe(css, ".missoes-colunas")) assert.doesNotMatch(r.corpo, /height\s*:[^;]*(vv-altura|\d[sld]?vh)/, `${r.media} ${r.seletor}`);
  const rolam = regrasDe(css, ".coluna-rolagem").filter((r) => /overflow(-y)?\s*:\s*(auto|scroll)/.test(r.corpo));
  assert.equal(rolam.length, 1);
  assert.match(rolam[0].media, /min-width:\s*1200px/);
  assert.match(rolam[0].media, /min-height:\s*900px/);
});

// Catálogo de agentes: com o texto entre o emblema e o botão, sobravam uns 90px para ele num cartão de 290px.
test("catálogo da equipe: a descrição e o botão têm a própria linha, na largura toda do cartão", () => {
  const css = readFileSync(join(UI, "estilo", "paineis.css"), "utf8");
  const corpo = (seletor: string) => regrasDe(css, seletor).filter((r) => r.seletor === seletor).map((r) => r.corpo).join(";");
  assert.match(corpo(".cartao-catalogo"), /display\s*:\s*grid/);
  for (const parte of [".sobre", ".limite", ".acao"]) assert.match(corpo(`.cartao-catalogo > ${parte}`), /grid-column\s*:\s*1 \/ -1/, parte);
  const tela = readFileSync(join(UI, "telas", "EstacaoTripulacao.tsx"), "utf8");
  const cartao = tela.slice(tela.indexOf('className="cartao-catalogo"'), tela.indexOf('className="cartao-catalogo"') + 1600);
  for (const classe of ["quem", "pequeno sobre", "pequeno fraco limite", "acao"]) assert.ok(cartao.includes(`className="${classe}"`), classe);
});
