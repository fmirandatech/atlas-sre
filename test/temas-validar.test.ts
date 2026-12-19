import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { validarTema, resolverEmbutidos, contraste, misturar, comAlfa, CHAVES_COR, TEMA_INICIAL, TEMA_RAIZ, LIMITE_ARQUIVO, type Tema } from "../src/temas/tema.ts";
import { lerTemaYaml, validarTemaYaml } from "../src/temas/ler-yaml.ts";

const TEMAS = join(dirname(fileURLToPath(import.meta.url)), "..", "ui", "src", "temas");

function lerEmbutidos(): Record<string, unknown> {
  const lidos: Record<string, unknown> = {};
  for (const id of readdirSync(TEMAS)) {
    const arq = join(TEMAS, id, "tema.yaml");
    if (!existsSync(arq)) continue;
    const r = lerTemaYaml(readFileSync(arq, "utf8"));
    assert.ok(r.ok, `${id}: ${JSON.stringify(!r.ok && r.erros)}`);
    lidos[id] = r.dados;
  }
  return lidos;
}
const RESOLVIDOS = resolverEmbutidos(lerEmbutidos());
const EMB: Record<string, Tema> = RESOLVIDOS.temas;

/** Um tema do usuário mínimo e válido, com o que o teste quiser trocar. */
const usuario = (extra: Record<string, unknown> = {}) => ({ id: "meu-tema", nome: "Meu tema", formato: 1, ...extra });
const validarUsuario = (dados: unknown) => validarTema(dados, { idEsperado: (dados as any)?.id, embutidos: EMB, doUsuario: true });
const campos = (r: ReturnType<typeof validarTema>) => (r.ok ? [] : r.erros.map((e) => e.campo));

test("temas embutidos: padrao e console passam, completos, e o tema inicial existe", () => {
  assert.deepEqual(RESOLVIDOS.recusados, {});
  assert.ok(EMB[TEMA_RAIZ], "o tema raiz precisa existir");
  assert.ok(EMB.console);
  assert.ok(EMB[TEMA_INICIAL], "o tema inicial precisa ser um embutido");
  for (const t of Object.values(EMB)) for (const k of CHAVES_COR) assert.match(t.cores[k], /^#[0-9a-f]{6,8}$/, `${t.id}.${k}`);
  assert.equal(EMB.console.formas.moldura, "cotovelo");
  assert.equal(EMB.padrao.formas.moldura, "reta");
});

test("tema do usuário mínimo herda tudo do padrao", () => {
  const r = validarUsuario(usuario());
  assert.ok(r.ok);
  assert.deepEqual(r.tema.cores, EMB.padrao.cores);
  assert.equal(r.tema.formas.moldura, "reta");
  assert.equal(r.tema.base, null);
});

test("base: herda do embutido e sobrepõe só o que declara, inclusive o vocabulário", () => {
  const r = validarUsuario(usuario({ base: "console", cores: { acento: "#ABC" }, vocabulario: { "estacao.trilha": "Rastro" } }));
  assert.ok(r.ok);
  assert.equal(r.tema.cores.acento, "#abc");
  assert.equal(r.tema.cores.fundo, EMB.console.cores.fundo);
  assert.equal(r.tema.formas.moldura, "cotovelo");
  assert.equal(r.tema.vocabulario["estacao.ponte"], EMB.console.vocabulario["estacao.ponte"]);
  assert.equal(r.tema.vocabulario["estacao.trilha"], "Rastro");
});

test("recusa chave desconhecida em qualquer nível, com o campo", () => {
  assert.deepEqual(campos(validarUsuario(usuario({ css: "body{}" }))), ["css"]);
  assert.deepEqual(campos(validarUsuario(usuario({ cores: { fundo: "#000", roxo: "#f0f" } }))), ["cores.roxo"]);
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { sombra: 3 } }))), ["formas.sombra"]);
  assert.deepEqual(campos(validarUsuario(usuario({ __proto__x: 1 }))), ["__proto__x"]);
});

test("__proto__ vindo do YAML não polui nada e é recusado como chave desconhecida", () => {
  const r = validarTemaYaml("id: meu-tema\nnome: X\nformato: 1\n__proto__:\n  polu: 1\n", { idEsperado: "meu-tema", embutidos: EMB, doUsuario: true });
  assert.equal(r.ok, false);
  assert.deepEqual(campos(r), ["__proto__"]);
  assert.equal(({} as any).polu, undefined);
});

test("cor só em #rgb, #rrggbb ou #rrggbbaa: nada de url(), var(), nome livre ou fechar o estilo", () => {
  for (const ruim of ["url(https://x.y/a.png)", "var(--x)", "red", "#12", "#12345", "#1234567", "#ggg", "#fff;}body{display:none", "</style><script>", "rgb(1,2,3)", "", 123, null, ["#fff"]]) {
    const r = validarUsuario(usuario({ cores: { fundo: ruim } }));
    assert.deepEqual(campos(r), ["cores.fundo"], String(ruim));
    assert.match(!r.ok ? r.erros[0].motivo : "", /#rgb/);
  }
  for (const bom of ["#fff", "#A0b1C2", "#a0b1c2ff"]) assert.ok(validarUsuario(usuario({ cores: { fundo: bom, painel: bom, texto: "#000" } })).ok, bom);
});

test("fonte só da lista embutida", () => {
  assert.deepEqual(campos(validarUsuario(usuario({ fontes: { rotulo: "Comic Sans" } }))), ["fontes.rotulo"]);
  assert.deepEqual(campos(validarUsuario(usuario({ fontes: { dado: "url(x.woff)" } }))), ["fontes.dado"]);
  assert.ok(validarUsuario(usuario({ fontes: { rotulo: "saira-condensed", dado: "jetbrains-mono" } })).ok);
});

test("número fora da faixa ou que não é número é recusado", () => {
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { raio: 25 } }))), ["formas.raio"]);
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { raio: -1 } }))), ["formas.raio"]);
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { raio: "12px" } }))), ["formas.raio"]);
  assert.deepEqual(campos(validarUsuario(usuario({ movimento: { intensidade: 1.5 } }))), ["movimento.intensidade"]);
  assert.deepEqual(campos(validarUsuario(usuario({ movimento: { intensidade: Number.NaN } }))), ["movimento.intensidade"]);
  assert.deepEqual(campos(validarUsuario(usuario({ movimento: { "entrada-paineis": "sim" } }))), ["movimento.entrada-paineis"]);
  assert.ok(validarUsuario(usuario({ formas: { raio: 0 }, movimento: { intensidade: 1 } })).ok);
});

test("formas, som e ícones só entre as variantes do núcleo", () => {
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { moldura: "curva" } }))), ["formas.moldura"]);
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { transicao: "explosao" } }))), ["formas.transicao"]);
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { relogio: "digital" } }))), ["formas.relogio"]);
  assert.deepEqual(campos(validarUsuario(usuario({ formas: { "caixa-rotulos": "baixa" } }))), ["formas.caixa-rotulos"]);
  assert.deepEqual(campos(validarUsuario(usuario({ som: { "de-inicio": true } }))), ["som.de-inicio"]);
  assert.deepEqual(campos(validarUsuario(usuario({ icones: "emoji" }))), ["icones"]);
});

test("id: formato, igual à pasta, e tema do usuário não usa id de embutido", () => {
  assert.deepEqual(campos(validarUsuario(usuario({ id: "Meu_Tema" }))), ["id"]);
  assert.deepEqual(campos(validarUsuario(usuario({ id: "../fora" }))), ["id"]);
  assert.deepEqual(campos(validarUsuario(usuario({ id: "x".repeat(41) }))), ["id"]);
  assert.deepEqual(campos(validarTema(usuario(), { idEsperado: "outra-pasta", embutidos: EMB, doUsuario: true })), ["id"]);
  for (const id of Object.keys(EMB)) {
    const r = validarUsuario(usuario({ id }));
    assert.deepEqual(campos(r), ["id"], id);
    assert.match(!r.ok ? r.erros[0].motivo : "", /embutido/);
  }
});

test("formato desconhecido ou ausente é recusado; base só de embutido", () => {
  assert.deepEqual(campos(validarUsuario(usuario({ formato: 2 }))), ["formato"]);
  assert.deepEqual(campos(validarUsuario(usuario({ formato: "1" }))), ["formato"]);
  const { formato: _f, ...semFormato } = usuario();
  assert.deepEqual(campos(validarUsuario(semFormato)), ["formato"]);
  assert.deepEqual(campos(validarUsuario(usuario({ base: "nao-existe" }))), ["base"]);
  assert.deepEqual(campos(validarUsuario(usuario({ base: "meu-tema" }))), ["base"]);
});

test("textos: puros e com limite (nome, descrição, vocabulário)", () => {
  assert.deepEqual(campos(validarUsuario(usuario({ nome: "x".repeat(41) }))), ["nome"]);
  assert.deepEqual(campos(validarUsuario(usuario({ nome: "" }))), ["nome"]);
  assert.deepEqual(campos(validarUsuario(usuario({ descricao: "<img src=x onerror=alert(1)>" }))), ["descricao"]);
  assert.deepEqual(campos(validarUsuario(usuario({ vocabulario: { "estacao.ponte": "x".repeat(161) } }))), ["vocabulario.estacao.ponte"]);
  assert.deepEqual(campos(validarUsuario(usuario({ vocabulario: { "estacao.ponte": "</style>" } }))), ["vocabulario.estacao.ponte"]);
  assert.deepEqual(campos(validarUsuario(usuario({ vocabulario: { "estacao.ponte": "linha\nquebrada" } }))), ["vocabulario.estacao.ponte"]);
  assert.deepEqual(campos(validarUsuario(usuario({ vocabulario: { "estacao.ponte": 3 } }))), ["vocabulario.estacao.ponte"]);
  assert.deepEqual(campos(validarUsuario(usuario({ vocabulario: { "Estacao Ponte": "x" } }))), ["vocabulario.Estacao Ponte"]);
  assert.deepEqual(campos(validarUsuario(usuario({ vocabulario: { "casca.transicao.missao": "Tarefa {n" } }))), ["vocabulario.casca.transicao.missao"]);
  const muitas = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`a.b${i}`, "x"]));
  assert.deepEqual(campos(validarUsuario(usuario({ vocabulario: muitas }))), ["vocabulario"]);
  assert.ok(validarUsuario(usuario({ vocabulario: { "casca.transicao.missao": "Tarefa {n}", "estacao.ponte": "Sala de controle" } })).ok);
});

test("chave de vocabulário que o catálogo não conhece: aviso, não recusa", () => {
  const r = validarTema(usuario({ vocabulario: { "estacao.inventada": "X" } }), { embutidos: EMB, doUsuario: true, chavesVocabulario: ["estacao.ponte"] });
  assert.ok(r.ok);
  assert.deepEqual(r.avisos.map((a) => a.campo), ["vocabulario.estacao.inventada"]);
});

test("contraste abaixo de AA entre texto e fundo/painel: aviso, sem recusar", () => {
  const r = validarUsuario(usuario({ cores: { texto: "#333333", fundo: "#222222", painel: "#ffffff" } }));
  assert.ok(r.ok);
  assert.equal(r.avisos.filter((a) => a.campo === "cores.texto").length, 1);
  assert.match(r.avisos[0].motivo, /fundo/);
  assert.deepEqual(RESOLVIDOS.avisos, {}, "os temas embutidos passam no AA");
});

test("YAML: arquivo enorme, alias (expansão), chave repetida e coisa que não é mapa são recusados sem exceção", () => {
  const grande = `id: meu-tema\nnome: X\nformato: 1\ndescricao: "${"a".repeat(LIMITE_ARQUIVO)}"\n`;
  assert.deepEqual(campos(validarTemaYaml(grande)), ["arquivo"]);
  const bomba = "a: &a [x, x, x]\nb: &b [*a, *a, *a]\nc: [*b, *b, *b]\n";
  assert.deepEqual(campos(validarTemaYaml(bomba)), ["arquivo"]);
  assert.deepEqual(campos(validarTemaYaml("id: a\nid: b\n")), ["arquivo"]);
  for (const ruim of ["", "- a\n- b\n", "só um texto", "42", "{{{", "nome: !!binary aGk=\nid: meu-tema\nformato: 1\n"]) {
    const r = validarTemaYaml(ruim, { embutidos: EMB, doUsuario: true });
    assert.equal(r.ok, false, JSON.stringify(ruim));
  }
  assert.equal(validarTema(null).ok, false);
  assert.equal(validarTema([]).ok, false);
});

test("o tema raiz não tem de onde herdar: precisa ser completo", () => {
  const r = validarTema({ id: TEMA_RAIZ, nome: "Atlas", formato: 1, cores: { fundo: "#000" } });
  assert.equal(r.ok, false);
  assert.ok(campos(r).includes("cores.texto"));
  assert.ok(campos(r).includes("formas.moldura"));
});

test("utilidades de cor: mistura como o color-mix, alfa para o canvas e contraste WCAG", () => {
  assert.equal(misturar("#ffffff", "#000000", 0.5), "#808080");
  assert.equal(misturar("#f00", "#00f", 1), "#ff0000");
  assert.equal(comAlfa("#e3a23f", 0.5), "rgba(227,162,63,0.500)");
  assert.equal(Math.round(contraste("#ffffff", "#000000")), 21);
  assert.equal(contraste("#777777", "#777777"), 1);
});
