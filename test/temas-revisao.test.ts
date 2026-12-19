// Correções da revisão independente do plano 12 (frente do seletor). Cada teste falhava antes da correção.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { traduzirPagina, textosDaEntrada } from "../src/entrada/vocabulario.ts";
import { vestirPagina, embutidosDoDisco } from "../src/temas/servidor.ts";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");

test("revisão 1: frase com $', $`, $& e $$ entra literal na página (nada de padrão especial do replace)", () => {
  const html = readFileSync(join(RAIZ, "src", "entrada", "paginas", "boas-vindas.html"), "utf8");
  const especiais = ["voltar $' fim", "antes $` depois", "eco $& eco", "dois $$ um", "grupo $1"];
  for (const frase of especiais) {
    const textos = { ...textosDaEntrada(null), "entrada.boas-vindas.voltar": frase };
    const saida = traduzirPagina(html, textos);
    // A página continua inteira: um só bloco de dados, o fim do documento e a frase literal no link.
    assert.equal(saida.split('id="vocabulario"').length, 2, frase);
    assert.match(saida, /<\/html>\s*$/, frase);
    assert.ok(saida.includes(`data-sair>${frase.replace(/&/g, "&amp;").replace(/'/g, "&#39;")}</a>`), frase);
    const json = saida.match(/<script type="application\/json" id="vocabulario">([^<]*)<\/script>/)![1];
    assert.equal(JSON.parse(json)["entrada.boas-vindas.voltar"], frase);
    assert.ok(saida.length < html.length * 3, frase);
  }
  const vestida = vestirPagina("<html><head></head></html>", embutidosDoDisco().padrao);
  assert.match(vestida, /<\/style>\n<\/head><\/html>$/);
});

test("revisão 6: a entrada usa os embutidos de src/temas/servidor.ts (um leitor só)", () => {
  const fonte = readFileSync(join(RAIZ, "src", "entrada", "vocabulario.ts"), "utf8");
  assert.match(fonte, /embutidosDoDisco/);
  assert.doesNotMatch(fonte, /readdirSync|resolverEmbutidos/);
  assert.deepEqual(textosDaEntrada("console"), textosDaEntrada(embutidosDoDisco().console));
});

test("revisão 5: texto do tema recusa controle C1, separadores de linha, invisíveis, marcas de direção e BOM", async () => {
  const { validarTema } = await import("../src/temas/tema.ts");
  const base = { id: "t", nome: "ok", formato: 1, base: "padrao" };
  const embutidos = embutidosDoDisco();
  const valida = (nome: string) => validarTema({ ...base, nome }, { embutidos, doUsuario: true, idEsperado: "t" }).ok;
  assert.equal(valida("Tema comum, com acento e ç"), true);
  const proibidos = [0x80, 0x85, 0x9f, 0x2028, 0x2029, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0xfeff];
  for (const c of proibidos) assert.equal(valida(`a${String.fromCodePoint(c)}b`), false, `U+${c.toString(16).toUpperCase().padStart(4, "0")}`);
  const vocab = validarTema({ ...base, vocabulario: { "estacao.ponte": "Pon\u202Ete" } }, { embutidos, doUsuario: true, idEsperado: "t" });
  assert.equal(vocab.ok, false);
});

test("revisão 3: cache por assinatura do arquivo; entrada resolve só o tema da instalação; /api/temas sem o tema resolvido", async () => {
  const { listaDeTemas, temaDaInstalacao, contagem } = await import("../src/temas/servidor.ts");
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const pasta = mkdtempSync(join(tmpdir(), "temas-cache-"));
  const tema = (id: string, acento: string) => `id: ${id}\nnome: ${id}\nformato: 1\nbase: padrao\ncores:\n  acento: "${acento}"\n`;
  for (const id of ["um", "dois", "tres"]) { mkdirSync(join(pasta, id)); writeFileSync(join(pasta, id, "tema.yaml"), tema(id, "#111111")); }
  const embutidos = embutidosDoDisco();
  const l1 = listaDeTemas({ pasta, embutidos });
  const depoisDaPrimeira = contagem.leituras;
  const l2 = listaDeTemas({ pasta, embutidos });
  assert.equal(contagem.leituras, depoisDaPrimeira, "a segunda lista não relê nada");
  assert.deepEqual(l2, l1);
  // Nenhum item da resposta leva o tema resolvido: a interface só usa (e revalida) os dados.
  for (const t of l1.temas) assert.equal(Object.hasOwn(t, "tema"), false, t.id);
  // Mudou um arquivo: só ele é relido, e a lista mostra o novo.
  writeFileSync(join(pasta, "dois", "tema.yaml"), tema("dois", "#222222") + "# outro tamanho\n");
  const l3 = listaDeTemas({ pasta, embutidos });
  assert.equal(contagem.leituras, depoisDaPrimeira + 1);
  assert.equal((l3.temas.find((t) => t.id === "dois") as any).dados.cores.acento, "#222222");
  // Entrada: tema embutido não lê pasta; tema do usuário lê só a pasta dele (e do cache).
  const antes = contagem.leituras;
  assert.equal(temaDaInstalacao("padrao", { pasta, embutidos })?.id, "padrao");
  assert.equal(temaDaInstalacao("um", { pasta, embutidos })?.cores.acento, "#111111");
  assert.equal(contagem.leituras, antes, "tudo do cache");
  mkdirSync(join(pasta, "quatro")); writeFileSync(join(pasta, "quatro", "tema.yaml"), tema("quatro", "#444444"));
  assert.equal(temaDaInstalacao("quatro", { pasta, embutidos })?.cores.acento, "#444444");
  assert.equal(contagem.leituras, antes + 1, "só a pasta do tema da instalação");
  assert.equal(temaDaInstalacao("../um", { pasta, embutidos })?.id, embutidos.padrao ? "padrao" : undefined);
});

test("revisão 11: tema.yaml que é FIFO não trava a leitura e é recusado", async () => {
  const { listaDeTemas } = await import("../src/temas/servidor.ts");
  const { mkdtempSync, mkdirSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { tmpdir } = await import("node:os");
  const pasta = mkdtempSync(join(tmpdir(), "temas-fifo-"));
  mkdirSync(join(pasta, "cano"));
  execFileSync("mkfifo", [join(pasta, "cano", "tema.yaml")]);
  const l = listaDeTemas({ pasta, embutidos: embutidosDoDisco() });
  const t = l.temas.find((x) => x.id === "cano") as any;
  assert.equal(t.ok, false);
  assert.match(t.erros[0].motivo, /arquivo comum/);
  const fonte = readFileSync(join(RAIZ, "src", "temas", "servidor.ts"), "utf8");
  assert.match(fonte, /O_NONBLOCK/);
  assert.match(fonte, /fstatSync\(fd\)[\s\S]{0,80}isFile\(\)/);
});

test("revisão 8: a entrada serve a Manrope variável e declara o @font-face no tema padrão", async () => {
  const { estiloDaEntrada, arquivoDeFonte } = await import("../src/temas/servidor.ts");
  const { existsSync } = await import("node:fs");
  const padrao = embutidosDoDisco().padrao;
  assert.equal(padrao.fontes.rotulo, "manrope");
  const css = estiloDaEntrada(padrao);
  assert.match(css, /@font-face\{font-family:"Manrope Variable";font-weight:200 800;[^}]*\/entrada\/fonte\/manrope-latin-wght-normal\.woff2/);
  const arq = arquivoDeFonte("manrope-latin-wght-normal.woff2");
  assert.ok(arq && existsSync(arq), String(arq));
});

test("revisão 9: tema: segue a regra do ATLAS_CONFIG (como o terminal) e avisa uma vez só", async (t) => {
  const { lerTemaDaInstalacao, caminhosDoTema } = await import("../src/config.ts");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const p = mkdtempSync(join(tmpdir(), "cfg-tema-"));
  const geral = join(p, "geral.yaml"), proprio = join(p, "proprio.yaml");
  assert.deepEqual(caminhosDoTema({}, null, geral), [geral]);
  assert.deepEqual(caminhosDoTema({ ATLAS_CONFIG: proprio }, null, geral), [proprio, geral]);
  assert.deepEqual(caminhosDoTema({ ATLAS_CONFIG: proprio }, { id: "a" }, geral), [geral], "em instância, só o geral");
  writeFileSync(geral, "tema: console\n");
  writeFileSync(proprio, "operador: x\n");
  assert.equal(lerTemaDaInstalacao([proprio, geral]), "console", "sem tema no próprio, vale o geral");
  writeFileSync(proprio, "tema: padrao\n");
  assert.equal(lerTemaDaInstalacao([proprio, geral]), "padrao", "o próprio vence");
  const avisos: string[] = [];
  t.mock.method(console, "warn", (m: string) => { avisos.push(m); });
  const ruim = join(p, "ruim.yaml"); writeFileSync(ruim, "tema: \"Não É Id\"\n");
  for (let i = 0; i < 5; i++) assert.equal(lerTemaDaInstalacao(ruim), null);
  assert.equal(avisos.length, 1);
});

/** Roda public/tema-inicial.js num DOM falso; devolve o que ele escreveu na raiz. */
async function rodarTemaInicial(guardado: unknown, conta: { meta?: string; marcada?: string } = {}) {
  const vm = await import("node:vm");
  const vars: Record<string, string> = {}, attrs: Record<string, string> = {};
  const loja: Record<string, string> = { "atlas.tema.aplicado": typeof guardado === "string" ? guardado : JSON.stringify(guardado) };
  if (conta.marcada) loja["atlas.tema.conta"] = conta.marcada;
  const contexto = {
    localStorage: { getItem: (k: string) => (Object.hasOwn(loja, k) ? loja[k] : null) },
    document: {
      querySelector: () => (conta.meta ? { content: conta.meta } : null),
      documentElement: { style: { setProperty: (k: string, v: string) => { vars[k] = v; } }, setAttribute: (k: string, v: string) => { attrs[k] = v; } },
    },
  };
  vm.runInNewContext(readFileSync(join(RAIZ, "ui", "public", "tema-inicial.js"), "utf8"), contexto);
  return { vars, attrs };
}

test("revisão 12: tema-inicial.js só reaplica variável conhecida com valor no formato e atributo da lista", async () => {
  const { variaveisDoTema, atributosDoTema } = await import("../ui/src/tema.ts");
  const { FONTES, OPCOES } = await import("../src/temas/tema.ts");
  const js = readFileSync(join(RAIZ, "ui", "public", "tema-inicial.js"), "utf8");
  // Todo tema embutido volta inteiro: as listas do script cobrem tudo o que tema.ts grava.
  for (const tema of Object.values(embutidosDoDisco())) {
    const r = await rodarTemaInicial({ id: tema.id, variaveis: variaveisDoTema(tema), atributos: atributosDoTema(tema) });
    assert.deepEqual(r.vars, variaveisDoTema(tema), tema.id);
    assert.deepEqual(r.attrs, atributosDoTema(tema), tema.id);
  }
  // As listas do script batem com as do validador.
  for (const f of Object.values(FONTES)) assert.ok(js.includes(JSON.stringify(f).slice(1, -1)) || js.includes(f), f);
  for (const lista of [OPCOES.moldura, OPCOES.transicao, OPCOES.relogio, OPCOES["caixa-rotulos"], OPCOES.fundo]) for (const o of lista) assert.ok(js.includes(`"${o}"`), o);
  // Guardado adulterado: nada fora do formato chega à raiz.
  const ruim = await rodarTemaInicial({
    id: "x",
    variaveis: { "--casco": "url(https://x/y.png)", "--texto": "red", "--frota": "#12345", "--painel": "#0d121a", "--rotulo": "evil, sans-serif",
      "--dado": '"JetBrains Mono", ui-monospace, monospace', "--raio": "1px;}body{display:none", "--movimento-intensidade": "calc(1)",
      "--qualquer": "#ffffff", "--raio-falso": "4px", "color": "#fff" },
    atributos: { "data-tema": "Evil Id", "data-moldura": "triangulo", "data-transicao": "suave", onclick: "x", "data-movimento": "estrelas" },
  });
  assert.deepEqual(ruim.vars, { "--painel": "#0d121a", "--dado": '"JetBrains Mono", ui-monospace, monospace' });
  assert.deepEqual(ruim.attrs, { "data-transicao": "suave", "data-movimento": "estrelas" });
  // De outra conta: nada é reaplicado.
  const t = embutidosDoDisco().console;
  const outra = await rodarTemaInicial({ id: t.id, variaveis: variaveisDoTema(t), atributos: atributosDoTema(t) }, { meta: "bia", marcada: "ana" });
  assert.deepEqual(outra, { vars: {}, attrs: {} });
  assert.deepEqual(await rodarTemaInicial("{quebrado"), { vars: {}, attrs: {} });
});

const PLANO = { entrada: true, listaOk: true, eu: { tema: null }, navegador: null, salvoAntes: null, instalacao: "padrao", conhecidos: ["padrao", "console", "meu"], atual: "padrao", mudados: [] as string[], aplicar: true };

test("revisão 10: atrás da entrada, se /entrada/eu falhar, o tema na tela não troca", async () => {
  const { planoAoAbrir } = await import("../ui/src/temas-escolha.ts");
  // Navegador com "meu" (da conta); a lista chega, /entrada/eu falha: fica "meu", nada de cair na instalação.
  assert.deepEqual(planoAoAbrir({ ...PLANO, eu: null, atual: "meu", salvoAntes: null }), { salvo: null, trocarPara: null, reaplicar: false });
  // Com /entrada/eu respondendo, a conta decide (aqui, sem escolha: vale a instalação).
  assert.deepEqual(planoAoAbrir({ ...PLANO, atual: "meu" }), { salvo: null, trocarPara: "padrao", reaplicar: false });
  assert.deepEqual(planoAoAbrir({ ...PLANO, eu: { tema: "console" } }), { salvo: "console", trocarPara: "console", reaplicar: false });
  // Sem a lista, nada muda; sem a entrada, vale o navegador.
  assert.equal(planoAoAbrir({ ...PLANO, listaOk: false, eu: { tema: "console" } }).trocarPara, null);
  assert.deepEqual(planoAoAbrir({ ...PLANO, entrada: false, eu: null, navegador: "console" }), { salvo: "console", trocarPara: "console", reaplicar: false });
  // Falhou: a escolha que já se sabia continua.
  assert.equal(planoAoAbrir({ ...PLANO, eu: null, salvoAntes: "meu", atual: "meu" }).salvo, "meu");
});

test("revisão 2: tema do usuário em uso, editado no disco, é reaplicado quando a lista chega", async () => {
  const { planoAoAbrir, temasMudados } = await import("../ui/src/temas-escolha.ts");
  const antes = new Map<string, unknown>([["meu", { cores: { acento: "#111111" } }]]);
  assert.deepEqual(temasMudados(antes, [["meu", { cores: { acento: "#222222" } }], ["novo", {}]]), ["meu"]);
  assert.deepEqual(temasMudados(antes, [["meu", { cores: { acento: "#111111" } }]]), []);
  const plano = { ...PLANO, eu: { tema: "meu" }, atual: "meu", mudados: ["meu"] };
  assert.deepEqual(planoAoAbrir(plano), { salvo: "meu", trocarPara: null, reaplicar: true });
  assert.equal(planoAoAbrir({ ...plano, mudados: [] }).reaplicar, false);
  // Também quando a entrada falhou ou o seletor só recarrega a lista (sem trocar de tema).
  assert.equal(planoAoAbrir({ ...plano, eu: null }).reaplicar, true);
  assert.equal(planoAoAbrir({ ...plano, aplicar: false }).reaplicar, true);
  // O carregador usa o plano e regrava os dados do tema do usuário ao reaplicar.
  const carregar = readFileSync(join(RAIZ, "ui", "src", "temas-carregar.ts"), "utf8");
  assert.match(carregar, /p\.reaplicar && atual\) trocarTema\(atual/);
  assert.match(carregar, /!como\.previa && dadosDoUsuario\.has\(t\.id\)\) gravar\(CHAVE_TEMA_USUARIO/);
});

test("revisão 4: a prévia não grava atlas.tema.aplicado; aplicar normal grava", async (t) => {
  const loja = new Map<string, string>();
  const g = globalThis as any;
  const antes = { document: g.document, localStorage: g.localStorage };
  g.document = { documentElement: { style: { setProperty() {} }, setAttribute() {} } };
  g.localStorage = { setItem: (k: string, v: string) => loja.set(k, v), getItem: (k: string) => loja.get(k) ?? null, removeItem: (k: string) => loja.delete(k) };
  t.after(() => { g.document = antes.document; g.localStorage = antes.localStorage; });
  const { aplicarTema, trocarTema, registrarTemas, aoMudarTema, temaAtual } = await import("../ui/src/tema.ts");
  const { console: tc, padrao } = embutidosDoDisco();
  registrarTemas([tc, padrao]);
  const vistos: boolean[] = [];
  const parar = aoMudarTema((_t, como) => vistos.push(como.previa));
  aplicarTema(padrao);
  assert.equal(JSON.parse(loja.get("atlas.tema.aplicado")!).id, "padrao");
  trocarTema("console", { guardar: false });
  assert.equal(temaAtual()?.id, "console", "a prévia aparece na tela");
  assert.equal(JSON.parse(loja.get("atlas.tema.aplicado")!).id, "padrao", "mas não é guardada");
  trocarTema("console");
  assert.equal(JSON.parse(loja.get("atlas.tema.aplicado")!).id, "console");
  assert.deepEqual(vistos, [false, true, false]);
  parar();
  const carregar = readFileSync(join(RAIZ, "ui", "src", "temas-carregar.ts"), "utf8");
  assert.match(carregar, /export function previa\(id: string\): boolean \{ return trocarTema\(id, \{ guardar: false \}\); \}/);
});
