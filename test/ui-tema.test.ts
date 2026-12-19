import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolverEmbutidos, CHAVES_COR, type Tema } from "../src/temas/tema.ts";
import { lerTemaYaml } from "../src/temas/ler-yaml.ts";
import { variaveisDoTema, atributosDoTema, cssDaRaiz, aplicarTema, trocarTema, registrarTemas, temaAtual, aoMudarTema, cor, paletaDosAgentes, aoDefinirSomDoTema } from "../ui/src/tema.ts";
import { t, preencher, nomeDaEstacao, CATALOGO_BASE } from "../ui/src/vocabulario.ts";
import { brasao } from "../ui/src/tripulacao.ts";

const UI = join(dirname(fileURLToPath(import.meta.url)), "..", "ui", "src");
const lidos: Record<string, unknown> = {};
for (const id of readdirSync(join(UI, "temas"))) {
  const arq = join(UI, "temas", id, "tema.yaml");
  if (existsSync(arq)) lidos[id] = (lerTemaYaml(readFileSync(arq, "utf8")) as { dados: unknown }).dados;
}
const { temas } = resolverEmbutidos(lidos, Object.keys(CATALOGO_BASE));
const CONSOLE = temas.console as Tema, PADRAO = temas.padrao as Tema;

test("console: a paleta e as fontes do painel de instrumentos (grafite, âmbar, verde-água, alarme)", () => {
  const v = variaveisDoTema(CONSOLE);
  const antes: Record<string, string> = {
    "--casco": "#0b0d0e", "--painel": "#121618", "--painel-2": "#192023", "--linha": "#263034", "--texto": "#e3e8e4",
    "--texto-fraco": "#8f9c98", "--frota": "#f5a524", "--missao": "#33d1c1", "--saude": "#5aa9ff", "--alerta": "#ff5a4a",
    "--comms": "#d4dc6a", "--ok": "#8ad66a", "--aguardo": "#ffd04d",
    "--rotulo": '"JetBrains Mono", ui-monospace, monospace', "--dado": '"JetBrains Mono", ui-monospace, monospace',
  };
  for (const [k, valor] of Object.entries(antes)) assert.equal(v[k], valor, k);
  assert.deepEqual(atributosDoTema(CONSOLE), {
    "data-tema": "console", "data-moldura": "cotovelo", "data-transicao": "varredura", "data-relogio": "bordo",
    "data-caixa-rotulos": "alta", "data-movimento": "nenhum", "data-entrada-paineis": "sim",
  });
});

test("variáveis: uma por chave de cor, mais fontes, raio e intensidade; o :root sai sem nada além delas", () => {
  const v = variaveisDoTema(PADRAO);
  assert.equal(Object.keys(v).length, CHAVES_COR.length + 4);
  for (const valor of Object.values(v)) assert.doesNotMatch(valor, /[;{}<>]/);
  assert.equal(v["--raio"], "12px");
  const css = cssDaRaiz(PADRAO);
  assert.match(css, /^:root\{[^{}]+\}$/);
});

test("toda variável CSS usada sem valor reserva existe (no tema, no CSS ou escrita pela casca)", () => {
  const doTema = new Set(Object.keys(variaveisDoTema(CONSOLE)));
  const arquivos: string[] = [];
  const andar = (d: string) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); if (f.isDirectory()) andar(p); else if (/\.(css|tsx?)$/.test(f.name)) arquivos.push(p); } };
  andar(UI);
  const textos = arquivos.map((a) => readFileSync(a, "utf8"));
  const declaradas = new Set<string>();
  for (const tx of textos) {
    for (const m of tx.matchAll(/(--[a-z0-9-]+)\s*:/g)) declaradas.add(m[1]);
    for (const m of tx.matchAll(/\["(--[a-z0-9-]+)" as any\]/g)) declaradas.add(m[1]);
    for (const m of tx.matchAll(/setProperty\("(--[a-z0-9-]+)"/g)) declaradas.add(m[1]);
  }
  const faltam = new Set<string>();
  for (const tx of textos) for (const m of tx.matchAll(/var\((--[a-z0-9-]+)\)/g)) if (!doTema.has(m[1]) && !declaradas.has(m[1])) faltam.add(m[1]);
  assert.deepEqual([...faltam], []);
});

test("t(): catálogo base na linguagem do padrão; o console sobrepõe; variáveis preenchidas", () => {
  aplicarTema(PADRAO);
  assert.equal(t("estacao.ponte"), "Central");
  assert.equal(nomeDaEstacao("frota"), "Infraestrutura");
  assert.equal(nomeDaEstacao("missoes"), "Missões");
  assert.equal(nomeDaEstacao("tripulacao"), "Equipe");
  assert.equal(nomeDaEstacao("diario"), "Diário");
  assert.equal(nomeDaEstacao("nao-existe"), "nao-existe");
  aplicarTema(CONSOLE);
  assert.equal(nomeDaEstacao("ponte"), "Ponte");
  assert.equal(nomeDaEstacao("frota"), "Frota");
  assert.equal(nomeDaEstacao("tripulacao"), "Tripulação");
  assert.equal(nomeDaEstacao("diario"), "Diário de bordo");
  assert.equal(nomeDaEstacao("missoes"), "Missões");
  assert.equal(t("casca.titulo"), "Atlas · Ponte de comando");
  assert.equal(t("casca.transicao.missao", { n: 12 }), "Missão 12");
  assert.equal(t("casca.relogio.bordo", { data: "352.5", hora: "10:00:00" }), "BORDO 352.5 · 10:00:00");
  assert.equal(preencher("a {x} {y}", { x: 1 }), "a 1 {y}");
});

test("console: os nomes da casca são os de antes dos temas", () => {
  aplicarTema(CONSOLE);
  const antes: Record<string, string> = {
    ponte: "Ponte", frota: "Frota", missoes: "Missões", tripulacao: "Tripulação", alertas: "Alertas", esteira: "Esteira",
    comunicacoes: "Comunicações", executor: "Executor", encaminhamentos: "Encaminhar", diario: "Diário de bordo",
    registros: "Registros", trilha: "Trilha", configuracao: "Configuração",
  };
  for (const [id, nome] of Object.entries(antes)) assert.equal(nomeDaEstacao(id), nome, id);
  assert.equal(t("casca.subtitulo"), "copiloto DevOps");
  assert.equal(t("casca.transicao.anuncio"), "acessando");
  assert.equal(t("casca.transicao.codigo", { codigo: "01-1234" }), "BORDO 01-1234");
});

test("troca de tema sem recarregar: avisa quem ouve, cores e som seguem o tema", () => {
  registrarTemas([CONSOLE, PADRAO]);
  const vistos: string[] = [];
  const sons: boolean[] = [];
  aoDefinirSomDoTema((l) => sons.push(l));
  const parar = aoMudarTema((tema) => vistos.push(tema.id));
  assert.equal(trocarTema("padrao"), true);
  assert.equal(temaAtual()?.id, "padrao");
  assert.equal(cor("acento"), PADRAO.cores.acento);
  assert.equal(trocarTema("nao-existe"), false);
  assert.equal(temaAtual()?.id, "padrao");
  assert.equal(trocarTema("console"), true);
  parar();
  trocarTema("padrao");
  assert.deepEqual(vistos, ["padrao", "console"]);
  assert.deepEqual(sons.slice(-3), [false, true, false]);
  trocarTema("console");
});

test("brasão: a cor padrão vem da paleta do tema", () => {
  trocarTema("console");
  assert.equal(paletaDosAgentes().length, 8);
  const svg = decodeURIComponent(brasao("Vigia", null));
  assert.ok(paletaDosAgentes().some((c) => svg.includes(c)));
  assert.match(decodeURIComponent(brasao("Vigia", null, ["#123456"])), /#123456/);
});
