import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { listaDeTemas, lerEmbutidos, padraoDaInstalacao, estiloDaEntrada, vestirPagina, temaDaInstalacao, arquivoDeFonte, LIMITE_TEMAS, type ItemAceito, type ItemRecusado } from "../src/temas/servidor.ts";
import { validarTemaYaml } from "../src/temas/ler-yaml.ts";
import { TEMA_INICIAL, LIMITE_ARQUIVO } from "../src/temas/tema.ts";
import { lerTemaDaInstalacao } from "../src/config.ts";
import { escolherTema, revalidarDoServidor, temaGuardado, motivoClaro } from "../ui/src/temas-escolha.ts";
import { criarEntrada, validarPreferencias, type Armazem } from "../src/entrada/server.ts";
import type { Conta } from "../src/entrada/contas.ts";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const EMBUTIDOS = lerEmbutidos();
const BOM = `id: bom\nnome: Bom\ndescricao: tema do teste\nautor: teste\nformato: 1\nbase: padrao\ncores:\n  acento: "#ff8800"\n`;

function pastaDeTemas(arquivos: Record<string, string>): string {
  const p = mkdtempSync(join(tmpdir(), "temas-"));
  for (const [id, texto] of Object.entries(arquivos)) { mkdirSync(join(p, id), { recursive: true }); writeFileSync(join(p, id, "tema.yaml"), texto); }
  return p;
}
const porId = (l: ReturnType<typeof listaDeTemas>, id: string) => l.temas.find((t) => t.id === id);

test("lista: embutidos com id e nome, tema do usuário bom aceito e resolvido pela base", () => {
  const l = listaDeTemas({ pasta: pastaDeTemas({ bom: BOM }), configurado: null });
  assert.ok(porId(l, "console")?.ok && porId(l, "padrao")?.ok);
  assert.equal((porId(l, "console") as any).nome, "Console de bordo");
  const bom = porId(l, "bom") as ItemAceito;
  assert.equal(bom.ok, true); assert.equal(bom.origem, "usuario");
  assert.equal((bom.dados as any).cores.acento, "#ff8800");
  // Resolvido pela base: quem resolve é a interface (revalidarDoServidor); o servidor confere o mesmo.
  const resolvido = revalidarDoServidor(JSON.parse(JSON.stringify(l)), EMBUTIDOS).doUsuario[0];
  assert.equal(resolvido.cores.acento, "#ff8800");
  assert.equal(resolvido.cores.fundo, EMBUTIDOS.padrao.cores.fundo);
  assert.equal(l.padrao, TEMA_INICIAL);
});

test("lista: tema malicioso ou malformado é recusado com campo e motivo, sem os dados, nunca lança", () => {
  const pasta = pastaDeTemas({
    url: BOM.replace("id: bom", "id: url").replace('"#ff8800"', '"url(https://x/y.png)"'),
    estilo: BOM.replace("id: bom", "id: estilo").replace("nome: Bom", "nome: </style><script>alert(1)</script>"),
    chave: BOM.replace("id: bom", "id: chave") + "css: 'body{}'\n",
    console: BOM.replace("id: bom", "id: console"),
    trocado: BOM,
    quebrado: "id: [\n",
    alias: "a: &x [1]\nb: *x\n",
    grande: BOM.replace("id: bom", "id: grande") + "#".repeat(LIMITE_ARQUIVO + 10) + "\n",
  });
  mkdirSync(join(pasta, "vazio"));
  mkdirSync(join(pasta, "Nome Ruim"));
  writeFileSync(join(pasta, "solto.yaml"), BOM);
  let l!: ReturnType<typeof listaDeTemas>;
  assert.doesNotThrow(() => { l = listaDeTemas({ pasta, configurado: null }); });
  const recusa = (id: string) => { const t = l.temas.find((x) => x.id === id && x.origem === "usuario") as ItemRecusado; assert.equal(t?.ok, false, id); assert.equal((t as any).dados, undefined, id); assert.equal((t as any).nome, undefined, id); return t.erros; };
  assert.ok(recusa("url").some((e) => e.campo === "cores.acento"));
  assert.ok(recusa("estilo").some((e) => e.campo === "nome"));
  assert.ok(recusa("chave").some((e) => e.campo === "css" && /desconhecida/.test(e.motivo)));
  assert.ok(recusa("console").some((e) => e.campo === "id" && /embutido/.test(e.motivo)));
  assert.ok(recusa("trocado").some((e) => e.campo === "id" && /nome da pasta/.test(e.motivo)));
  assert.ok(recusa("quebrado").some((e) => /YAML/.test(e.motivo)));
  assert.ok(recusa("alias").length > 0);
  assert.ok(recusa("grande").some((e) => e.campo === "arquivo" && /grande/.test(e.motivo)));
  assert.ok(recusa("vazio").some((e) => /tema\.yaml/.test(e.motivo)));
  assert.ok(recusa("Nome Ruim").some((e) => e.campo === "pasta"));
  // O embutido continua o de verdade, só uma vez.
  assert.equal(l.temas.filter((t) => t.id === "console").length, 2);
  assert.equal(l.temas.find((t) => t.id === "console" && t.origem === "embutido")?.ok, true);
  assert.equal(porId(l, "solto.yaml"), undefined);
  assert.equal(JSON.stringify(l).includes("<script>"), false);
});

test("lista: não segue atalho, nem da pasta do tema nem do tema.yaml, para fora da pasta", () => {
  const fora = pastaDeTemas({ escondido: BOM.replace("id: bom", "id: escondido") });
  const pasta = pastaDeTemas({});
  symlinkSync(join(fora, "escondido"), join(pasta, "escondido"));
  mkdirSync(join(pasta, "arquivo"));
  symlinkSync(join(fora, "escondido", "tema.yaml"), join(pasta, "arquivo", "tema.yaml"));
  const l = listaDeTemas({ pasta, configurado: null });
  assert.equal(porId(l, "escondido")?.ok, false);
  assert.match((porId(l, "escondido") as ItemRecusado).erros[0].motivo, /atalho/);
  assert.equal(porId(l, "arquivo")?.ok, false);
  assert.match((porId(l, "arquivo") as ItemRecusado).erros[0].motivo, /atalho/);
});

test("lista: pasta que não existe dá lista só com os embutidos; temas demais são recusados", () => {
  const l = listaDeTemas({ pasta: join(tmpdir(), "nao-existe-" + Date.now()), configurado: null });
  assert.deepEqual(l.temas.map((t) => t.origem), l.temas.map(() => "embutido"));
  const muitos: Record<string, string> = {};
  for (let i = 0; i < LIMITE_TEMAS + 3; i++) { const id = `t${String(i).padStart(3, "0")}`; muitos[id] = BOM.replace("id: bom", `id: ${id}`); }
  const l2 = listaDeTemas({ pasta: pastaDeTemas(muitos), configurado: null });
  assert.equal(l2.temas.filter((t) => t.origem === "usuario" && t.ok).length, LIMITE_TEMAS);
  assert.equal(l2.temas.filter((t) => t.origem === "usuario" && !t.ok).length, 3);
});

test("padrão da instalação: o configurado vale se existe e foi aceito; desconhecido cai no inicial com aviso", () => {
  assert.deepEqual(padraoDaInstalacao(null, ["console", "padrao"]), { id: TEMA_INICIAL, aviso: null });
  assert.deepEqual(padraoDaInstalacao("padrao", ["console", "padrao"]), { id: "padrao", aviso: null });
  const r = padraoDaInstalacao("sumiu", ["console", "padrao"]);
  assert.equal(r.id, TEMA_INICIAL); assert.match(r.aviso!, /sumiu/);
  const pasta = pastaDeTemas({ bom: BOM, ruim: "id: ruim\n" });
  assert.equal(listaDeTemas({ pasta, configurado: "bom" }).padrao, "bom");
  const l = listaDeTemas({ pasta, configurado: "ruim" });
  assert.equal(l.padrao, TEMA_INICIAL); assert.match(l.padrao_aviso!, /ruim/);
});

test("tema: no atlas.config.yaml geral, lido por config.ts; valor que não é id vira null", () => {
  const p = mkdtempSync(join(tmpdir(), "cfg-"));
  const arq = (t: string) => { const a = join(p, `c${Math.random()}.yaml`); writeFileSync(a, t); return a; };
  assert.equal(lerTemaDaInstalacao(arq("operador: x\ntema: padrao\n")), "padrao");
  assert.equal(lerTemaDaInstalacao(arq("operador: x\n")), null);
  assert.equal(lerTemaDaInstalacao(arq("tema: \"../../etc\"\n")), null);
  assert.equal(lerTemaDaInstalacao(arq("tema: [1, 2]\n")), null);
  assert.equal(lerTemaDaInstalacao(arq("tema: [\n")), null);
  assert.equal(lerTemaDaInstalacao(join(p, "nao-existe.yaml")), null);
});

test("ordem de escolha: conta, instalação, inicial (atrás da entrada); navegador, instalação, inicial (sem ela)", () => {
  const ids = ["console", "padrao", "bom"];
  assert.equal(escolherTema({ entrada: true, conta: "bom", navegador: "padrao", instalacao: "padrao" }, ids), "bom");
  assert.equal(escolherTema({ entrada: true, conta: null, navegador: "bom", instalacao: "padrao" }, ids), "padrao");
  assert.equal(escolherTema({ entrada: true, conta: "apagado", instalacao: "padrao" }, ids), "padrao");
  assert.equal(escolherTema({ entrada: true, conta: null, instalacao: null }, ids), TEMA_INICIAL);
  assert.equal(escolherTema({ entrada: false, conta: "bom", navegador: "padrao", instalacao: "bom" }, ids), "padrao");
  assert.equal(escolherTema({ entrada: false, navegador: null, instalacao: "bom" }, ids), "bom");
  assert.equal(escolherTema({ entrada: false, navegador: "x", instalacao: "y" }, ids), TEMA_INICIAL);
});

test("interface: revalida os temas do servidor com o mesmo validador; dado adulterado vira recusado", () => {
  const l = listaDeTemas({ pasta: pastaDeTemas({ bom: BOM, ruim: BOM.replace("id: bom", "id: ruim").replace('"#ff8800"', "vermelho") }), configurado: "bom" });
  const resp = JSON.parse(JSON.stringify(l));
  const s = revalidarDoServidor(resp, EMBUTIDOS);
  assert.deepEqual(s.doUsuario.map((t) => t.id), ["bom"]);
  assert.deepEqual(s.recusados.map((r) => r.id), ["ruim"]);
  assert.equal(s.padrao, "bom");
  // Um servidor (ou alguém no meio) que mande como aceito um tema com CSS injetado: a interface recusa.
  const adulterado = JSON.parse(JSON.stringify(l));
  const item = adulterado.temas.find((t: any) => t.id === "bom");
  item.dados.cores.acento = "red;}</style><style>body{background:url(x)}";
  const s2 = revalidarDoServidor(adulterado, EMBUTIDOS);
  assert.deepEqual(s2.doUsuario, []);
  assert.ok(s2.recusados[0].erros.some((e) => e.campo === "cores.acento"));
  // Id de embutido vindo como tema do usuário: recusado.
  const comoEmbutido = { temas: [{ id: "console", origem: "usuario", ok: true, dados: { ...item.dados, id: "console" } }] };
  assert.deepEqual(revalidarDoServidor(comoEmbutido as any, EMBUTIDOS).doUsuario, []);
  assert.deepEqual(revalidarDoServidor(null, EMBUTIDOS).doUsuario, []);
  assert.equal(motivoClaro({ campo: "cores.acento", motivo: "cor só em #rgb" }), "Em cores.acento: cor só em #rgb.");
});

test("interface: tema do usuário guardado no navegador só volta se passar no validador", () => {
  const dados = { id: "bom", nome: "Bom", formato: 1, base: "padrao", cores: { acento: "#ff8800" } };
  assert.equal(temaGuardado(JSON.stringify({ id: "bom", dados }), EMBUTIDOS)?.tema.cores.acento, "#ff8800");
  assert.equal(temaGuardado(JSON.stringify({ id: "bom", dados: { ...dados, cores: { acento: "url(x)" } } }), EMBUTIDOS), null);
  assert.equal(temaGuardado(JSON.stringify({ id: "outro", dados }), EMBUTIDOS), null);
  assert.equal(temaGuardado("{quebrado", EMBUTIDOS), null);
  assert.equal(temaGuardado(null, EMBUTIDOS), null);
});

test("páginas da entrada: estilo com as cores e a fonte do tema, sem script; fonte só da lista", () => {
  const css = estiloDaEntrada(EMBUTIDOS.console);
  assert.match(css, /^<style id="tema-instalacao">/);
  assert.ok(css.includes(`--fundo:${EMBUTIDOS.console.cores.fundo}`));
  assert.ok(css.includes(`--acento:${EMBUTIDOS.console.cores.acento}`));
  assert.match(css, /JetBrains Mono/);
  assert.match(css, /\/entrada\/fonte\/jetbrains-mono-latin-400-normal\.woff2/);
  assert.doesNotMatch(css, /<script|javascript:/);
  const html = vestirPagina("<html lang=\"pt-BR\"><head><title>x</title></head><body></body></html>", EMBUTIDOS.padrao);
  assert.match(html, /<html lang="pt-BR" data-tema="padrao">/);
  assert.match(html, /<style id="tema-instalacao">[^<]*<\/style>\n<\/head>/);
  assert.equal(vestirPagina("<html><head></head></html>", null), "<html><head></head></html>");
  assert.ok(arquivoDeFonte("saira-condensed-latin-400-normal.woff2")?.endsWith("saira-condensed-latin-400-normal.woff2"));
  assert.equal(arquivoDeFonte("../../../etc/passwd"), null);
  const pasta = pastaDeTemas({ bom: BOM });
  assert.equal(temaDaInstalacao("bom", { pasta, embutidos: EMBUTIDOS })?.cores.acento, "#ff8800");
  assert.equal(temaDaInstalacao("sumiu", { pasta, embutidos: EMBUTIDOS })?.id, TEMA_INICIAL);
});

test("docs: o tema de exemplo passa no validador como tema do usuário", () => {
  const texto = readFileSync(join(RAIZ, "docs", "exemplos", "tema-exemplo", "tema.yaml"), "utf8");
  const r = validarTemaYaml(texto, { idEsperado: "tema-exemplo", embutidos: EMBUTIDOS, doUsuario: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.avisos, []);
});

test("validarPreferencias: tema só como id, null volta ao padrão, e não vale por pacote", () => {
  assert.deepEqual(validarPreferencias({ tema: "meu-tema" }), { tema: "meu-tema" });
  assert.deepEqual(validarPreferencias({ tema: null }), { tema: null });
  assert.equal(typeof validarPreferencias({ tema: "../x" }), "string");
  assert.equal(typeof validarPreferencias({ tema: "</style>" }), "string");
  assert.equal(typeof validarPreferencias({ tema: 3 }), "string");
  assert.equal(typeof validarPreferencias({ tema: "a".repeat(41) }), "string");
  assert.equal(typeof validarPreferencias({ tema: "x", pacote: "a" }), "string");
});

// ---- entrada: preferência por conta e páginas vestidas ---------------------------------

const ORIGEM = "http://localhost:1";
const contas: Record<string, Conta> = {
  ana: { nome: "ana", papel: "operador", pacotes: ["a"], ativa: true },
  bia: { nome: "bia", papel: "operador", pacotes: ["a", "b"], ativa: true },
};
const sessoes = new Map<string, string>();
const prefs = new Map<string, any>();
const armazem: Armazem = {
  async sessaoValida(id) { const n = id && sessoes.get(id); return n ? contas[n] : null; },
  async conferirLogin() { return null; },
  async abrirSessao(nome) { const id = "T".repeat(42) + sessoes.size; sessoes.set(id, nome); return id; },
  async fecharSessao(id) { sessoes.delete(id); },
  async haContas() { return true; },
  async criarPrimeiroAdmin() {},
  async listarContas() { return Object.values(contas); },
  async criarConta() {}, async alterarConta() {}, async evento() {},
  async lerPreferencias(conta) { return prefs.get(conta) ?? { funcao: null, ponte: null, pacotes: {}, tema: null }; },
  async salvarPreferencias(conta, p) { prefs.set(conta, { funcao: null, ponte: null, pacotes: {}, tema: null, ...(prefs.get(conta) ?? {}), ...p }); },
};
let entrada: Server, base = "";
const pedir = (caminho: string, o: { metodo?: string; cookie?: string; corpo?: unknown } = {}) => new Promise<{ status: number; corpo: string; h: any }>((ok, erro) => {
  const r = request(base + caminho, { method: o.metodo ?? "GET", headers: { ...(o.cookie ? { cookie: `atlas_sessao=${o.cookie}` } : {}), ...(o.metodo === "POST" ? { origin: ORIGEM, "content-type": "application/json" } : {}) } }, (res) => {
    let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => ok({ status: res.statusCode!, corpo: t, h: res.headers }));
  });
  r.on("error", erro); r.end(o.corpo === undefined ? undefined : JSON.stringify(o.corpo));
});

before(async () => {
  const pasta = mkdtempSync(join(tmpdir(), "entrada-tema-"));
  const regs = ["a", "b"].map((id) => ({ id, nome: id, pasta, banco: `atlas_${id}`, porta_web: 1, porta_core: 1, atras_da_entrada: true }));
  entrada = criarEntrada({ armazem, registro: () => regs, segredo: () => "ab".repeat(32), origem: ORIGEM, proxyConfiavel: false, endereco: "127.0.0.1", temaDasPaginas: () => EMBUTIDOS.padrao });
  await new Promise<void>((r) => entrada.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(entrada.address() as AddressInfo).port}`;
});
after(() => { entrada.closeAllConnections(); entrada.close(); });

test("entrada: o tema da conta é gravado e devolvido em /entrada/eu, vale em todos os pacotes e não aparece para outra conta", async () => {
  const ana = await armazem.abrirSessao("ana", false), bia = await armazem.abrirSessao("bia", false);
  const eu = async (s: string, q = "") => JSON.parse((await pedir(`/entrada/eu${q}`, { cookie: s })).corpo);
  assert.equal((await eu(ana)).tema, null);
  assert.equal((await pedir("/entrada/preferencias", { metodo: "POST", cookie: ana, corpo: { tema: "padrao" } })).status, 200);
  assert.equal((await eu(ana)).tema, "padrao");
  assert.equal((await eu(ana, "?pacote=a")).tema, "padrao");
  assert.equal((await eu(bia)).tema, null);
  assert.equal((await eu(bia, "?pacote=a")).tema, null);
  assert.equal((await pedir("/entrada/preferencias", { metodo: "POST", cookie: bia, corpo: { tema: "</style>" } })).status, 400);
  assert.equal((await pedir("/entrada/preferencias", { metodo: "POST", cookie: bia, corpo: { tema: "console", pacote: "a" } })).status, 400);
  assert.equal((await pedir("/entrada/preferencias", { metodo: "POST", corpo: { tema: "console" } })).status, 401);
  assert.equal((await pedir("/entrada/preferencias", { metodo: "POST", cookie: ana, corpo: { tema: null } })).status, 200);
  assert.equal((await eu(ana)).tema, null);
});

test("entrada: login e boas-vindas saem com o tema da instalação; a fonte é servida só da lista", async () => {
  const login = await pedir("/entrada/login");
  assert.equal(login.status, 200);
  assert.match(login.corpo, /<style id="tema-instalacao">/);
  assert.ok(login.corpo.includes(`--fundo:${EMBUTIDOS.padrao.cores.fundo}`));
  assert.doesNotMatch(login.h["content-security-policy"], /script-src[^;]*unsafe-inline/);
  const ana = await armazem.abrirSessao("ana", false);
  assert.match((await pedir("/entrada/boas-vindas", { cookie: ana })).corpo, /data-tema="padrao"/);
  const f = await pedir("/entrada/fonte/saira-condensed-latin-400-normal.woff2");
  assert.equal(f.status, 200); assert.equal(f.h["content-type"], "font/woff2");
  assert.equal((await pedir("/entrada/fonte/..%2F..%2Fpackage.json")).status, 404);
  assert.equal((await pedir("/entrada/fonte/x.woff2")).status, 404);
});

test("troca de conta no mesmo navegador: o atlas-web marca a conta na página e o tema guardado só volta para a mesma conta", async () => {
  const { injetarConta } = await import("../src/dashboard/origem.ts");
  const html = "<html><head><title>x</title></head></html>";
  assert.match(injetarConta(html, "ana"), /<head><meta name="atlas-conta" content="ana">/);
  assert.equal(injetarConta(html, null), html);
  assert.equal(injetarConta(html, '"><script>'), html);
  const js = readFileSync(join(RAIZ, "ui", "public", "tema-inicial.js"), "utf8");
  assert.match(js, /meta\[name="atlas-conta"\]/);
  assert.match(js, /atlas\.tema\.conta/);
  const carregar = readFileSync(join(RAIZ, "ui", "src", "temas-carregar.ts"), "utf8");
  assert.match(carregar, /ler\(CHAVE_CONTA\) !== CONTA/);
});
