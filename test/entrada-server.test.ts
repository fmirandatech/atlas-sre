import { test, before, after } from "node:test";
import { aplicarNoPacote } from "../src/entrada/preferencias.ts";
import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { criarEntrada, enderecosDaEntrada, origensDaEntrada, type Armazem } from "../src/entrada/server.ts";
import type { Conta } from "../src/entrada/contas.ts";

const SEG = "ab".repeat(32);
let pacote: Server, entrada: Server, base = "", portaPacote = 0;
const ORIGEM = "http://localhost:1";

// "Pacote" falso: ecoa os cabeçalhos; /sse manda um pedaço e segura a conexão.
function pacoteFalso(): Server {
  return createServer((req, res) => {
    if (req.url === "/sse-cai") {
      // O core caindo no meio da transmissão: manda um pedaço e corta a conexão sem terminar a resposta.
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: oi\ndata: 1\n\n");
      setTimeout(() => res.socket?.destroy(), 100);
      return;
    }
    if (req.url === "/sse") {
      res.writeHead(200, { "content-type": "text/event-stream", "set-cookie": "x=1" });
      res.write("event: oi\ndata: 1\n\n");
      return;
    }
    res.writeHead(200, { "content-type": "application/json", "set-cookie": "x=1" }).end(JSON.stringify({ url: req.url, h: req.headers, metodo: req.method }));
  });
}

const contas: Record<string, Conta & { senha: string }> = {
  ana: { nome: "ana", papel: "operador", pacotes: ["a"], ativa: true, senha: "senha da ana 123" },
  adm: { nome: "adm", papel: "admin", pacotes: [], ativa: true, senha: "senha do adm 123" },
};
const sessoes = new Map<string, string>();
const prefs = new Map<string, { funcao: string | null; ponte: string[] | null }>();
const armazem: Armazem = {
  async sessaoValida(id) { const n = id && sessoes.get(id); return n ? contas[n] : null; },
  async conferirLogin(nome, senha) { const c = contas[nome]; return c && c.senha === senha ? c : null; },
  async abrirSessao(nome) { const id = "S".repeat(42) + sessoes.size; sessoes.set(id, nome); return id; },
  async fecharSessao(id) { sessoes.delete(id); },
  async contaAtiva(nome) { return contas[nome] ?? null; },
  async haContas() { return true; },
  async criarPrimeiroAdmin() { throw new Error("já existe uma conta: o primeiro acesso está encerrado"); },
  async listarContas() { return Object.values(contas); },
  async criarConta() {}, async alterarConta() {}, async evento() {},
  async lerPreferencias(conta) { return prefs.get(conta) ?? { funcao: null, ponte: null, pacotes: {} }; },
  async salvarPreferencias(conta, p, pacote) {
    const atual = prefs.get(conta) ?? { funcao: null, ponte: null, pacotes: {} };
    if (pacote) prefs.set(conta, { ...atual, pacotes: aplicarNoPacote(atual.pacotes, pacote, p) });
    else { const { limpar: _l, ...g } = p as any; prefs.set(conta, { ...atual, ...g }); }
  },
};

function pedir(caminho: string, o: { metodo?: string; cookie?: string; cabecalhos?: Record<string, string>; corpo?: string } = {}): Promise<{ status: number; h: any; corpo: string }> {
  return new Promise((ok, erro) => {
    const r = request(base + caminho, { method: o.metodo ?? "GET", headers: { ...(o.cookie ? { cookie: `atlas_sessao=${o.cookie}` } : {}), ...(o.cabecalhos ?? {}) } }, (res) => {
      let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => ok({ status: res.statusCode!, h: res.headers, corpo: t }));
    });
    r.on("error", erro); r.end(o.corpo);
  });
}

before(async () => {
  pacote = pacoteFalso(); await new Promise<void>((r) => pacote.listen(0, "127.0.0.1", r));
  portaPacote = (pacote.address() as AddressInfo).port;
  const pasta = mkdtempSync(join(tmpdir(), "entrada-srv-"));
  const regs = [{ id: "a", nome: "Pacote A", pasta, banco: "atlas_a", porta_web: portaPacote, porta_core: portaPacote, atras_da_entrada: true },
                { id: "b", nome: "Pacote B", pasta, banco: "atlas_b", porta_web: portaPacote, porta_core: portaPacote, atras_da_entrada: true }];
  entrada = criarEntrada({ armazem, registro: () => regs, segredo: () => SEG, origem: ORIGEM, proxyConfiavel: false, endereco: "127.0.0.1" });
  await new Promise<void>((r) => entrada.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(entrada.address() as AddressInfo).port}`;
});
after(() => { entrada.closeAllConnections(); pacote.closeAllConnections(); entrada.close(); pacote.close(); });

test("sem sessão: página vai ao login com a volta; API dá 401", async () => {
  const r = await pedir("/a/", { cabecalhos: { accept: "text/html" } });
  assert.equal(r.status, 302);
  assert.equal(r.h.location, "/entrada/login?volta=%2Fa%2F");
  assert.equal((await pedir("/a/api/x")).status, 401);
});

test("login, repasse com segredo, conta e Host interno; cabeçalho forjado não passa", async () => {
  assert.equal((await pedir("/entrada/login", { metodo: "POST", cabecalhos: { origin: "http://mal.exemplo", "content-type": "application/json" }, corpo: JSON.stringify({ nome: "ana", senha: "senha da ana 123" }) })).status, 403);
  const ruim = await pedir("/entrada/login", { metodo: "POST", cabecalhos: { origin: ORIGEM, "content-type": "application/json" }, corpo: JSON.stringify({ nome: "ana", senha: "errada errada" }) });
  assert.equal(ruim.status, 401);
  const l = await pedir("/entrada/login", { metodo: "POST", cabecalhos: { origin: ORIGEM, "content-type": "application/json" }, corpo: JSON.stringify({ nome: "ana", senha: "senha da ana 123" }) });
  assert.equal(l.status, 200);
  const ck = String(l.h["set-cookie"]);
  assert.match(ck, /atlas_sessao=[^;]+; .*HttpOnly/);
  assert.match(ck, /SameSite=Strict/);
  assert.match(ck, /Path=\//);
  const id = /atlas_sessao=([^;]+)/.exec(ck)![1];
  const r = await pedir("/a/api/x?y=1", { cookie: id, cabecalhos: { "x-atlas-conta": "adm", "x-atlas-entrada": "forjado" } });
  assert.equal(r.status, 200);
  const eco = JSON.parse(r.corpo);
  assert.equal(eco.url, "/api/x?y=1");
  assert.equal(eco.h["x-atlas-entrada"], SEG);
  assert.equal(eco.h["x-atlas-conta"], "ana");
  assert.equal(eco.h["x-atlas-base"], "/a");
  assert.equal(eco.h.host, `127.0.0.1:${portaPacote}`);
  assert.equal(eco.h.cookie, undefined);
  assert.equal(r.h["set-cookie"], undefined);
  assert.match(String(r.h["content-security-policy"]), /frame-ancestors 'none'/);
  assert.equal(r.h["x-content-type-options"], "nosniff");
  // core pelo prefixo
  assert.equal(JSON.parse((await pedir("/a/core/missoes", { cookie: id })).corpo).url, "/missoes");
  // fora da conta: 404 igual a inexistente
  const b = await pedir("/b/api/x", { cookie: id }), z = await pedir("/zz/api/x", { cookie: id });
  assert.equal(b.status, 404); assert.equal(z.status, 404); assert.equal(b.corpo, z.corpo);
  // escrita com outra origem não é repassada
  assert.equal((await pedir("/a/api/x", { metodo: "POST", cookie: id, cabecalhos: { origin: "http://mal.exemplo" } })).status, 403);
  // operador: contas e registro de pacotes são do admin
  assert.equal((await pedir("/entrada/contas", { cookie: id })).status, 403);
  assert.equal((await pedir("/a/core/config/pacotes", { cookie: id })).status, 403);
  // pacotes da conta
  assert.deepEqual(JSON.parse((await pedir("/entrada/pacotes", { cookie: id })).corpo), { pacotes: [{ id: "a", nome: "Pacote A" }] });
  assert.deepEqual(JSON.parse((await pedir("/entrada/eu", { cookie: id })).corpo), { nome: "ana", papel: "operador", funcao: null, ponte: null, funcao_geral: null, do_pacote: false, tema: null });
});

// O pacote lê os endereços da entrada só quando sobe. Se o endereço mudar depois, quem confere é a entrada.
test("endereço que só a entrada conhece: a escrita chega ao pacote com a origem dele; endereço estranho, não", async () => {
  const { escritaPermitida, origensProprias } = await import("../src/dashboard/origem.ts");
  const { origemPermitida } = await import("../src/agentd/server.ts");
  const doPacote = origensProprias(portaPacote, ["http://localhost:8780"]); // subiu antes de a entrada mudar
  assert.equal(doPacote.has(ORIGEM), false);
  const id = await armazem.abrirSessao("ana", false);
  for (const caminho of ["/a/core/missoes", "/a/api/x"]) {
    const r = await pedir(caminho, { metodo: "POST", cookie: id, cabecalhos: { origin: ORIGEM } });
    assert.equal(r.status, 200);
    const origem = JSON.parse(r.corpo).h.origin;
    assert.ok(escritaPermitida("POST", origem, doPacote), `${caminho}: ${origem}`);
    assert.ok(origemPermitida(origem, "/missoes", doPacote, new Set()), `${caminho}: ${origem}`);
  }
  // Leitura com origem estranha segue com a origem que veio: o pacote a recusa.
  const estranha = await pedir("/a/core/missoes", { cookie: id, cabecalhos: { origin: "http://mal.exemplo" } });
  assert.equal(JSON.parse(estranha.corpo).h.origin, "http://mal.exemplo");
  // Sem origem, continua sem.
  assert.equal(JSON.parse((await pedir("/a/core/missoes", { cookie: id })).corpo).h.origin, undefined);
  // Escrita com origem estranha: recusada na entrada, com o que fazer.
  const nega = await pedir("/a/core/missoes", { metodo: "POST", cookie: id, cabecalhos: { origin: "http://mal.exemplo" } });
  assert.equal(nega.status, 403);
  assert.match(JSON.parse(nega.corpo).erro, /endereço que o Atlas não conhece.*entrada\.env.*restart atlas-entrada/s);
});

test("ícone da aba: sai sem sessão, e as páginas da entrada e a interface o declaram", async () => {
  for (const caminho of ["/favicon.ico", "/entrada/icone.svg"]) {
    const r = await pedir(caminho);
    assert.equal(r.status, 200, caminho);
    assert.equal(r.h["content-type"], "image/svg+xml");
    assert.match(r.corpo, /^<svg /);
    assert.doesNotMatch(r.corpo, /<script|href=/);
  }
  assert.match((await pedir("/entrada/login")).corpo, /<link rel="icon" href="\/entrada\/icone\.svg"/);
  const { readFileSync } = await import("node:fs");
  const raiz = new URL("../", import.meta.url);
  assert.match(readFileSync(new URL("src/entrada/paginas/boas-vindas.html", raiz), "utf8"), /<link rel="icon" href="\/entrada\/icone\.svg"/);
  assert.match(readFileSync(new URL("ui/index.html", raiz), "utf8"), /<link rel="icon" href="\.\/icone\.svg"/);
});

test("SSE chega em pedaços antes de terminar", async () => {
  const id = await armazem.abrirSessao("ana", false);
  const primeiro = await new Promise<string>((ok, erro) => {
    const r = request(base + "/a/core/sse", { headers: { cookie: `atlas_sessao=${id}` } }, (res) => {
      res.once("data", (d) => { ok(String(d)); r.destroy(); });
    });
    r.on("error", (e) => { if (!String(e).includes("socket hang up")) erro(e); });
    r.end();
    setTimeout(() => erro(new Error("o pedaço não chegou")), 2000);
  });
  assert.match(primeiro, /event: oi/);
});

test("volta do login só aceita caminho local", async () => {
  const r = await pedir("/entrada/login?volta=//mal.exemplo/x", { cabecalhos: { accept: "text/html" } });
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.corpo, /mal\.exemplo/);
});

test("endereço público com origem http não sobe", () => {
  assert.throws(() => criarEntrada({ armazem, registro: () => [], segredo: () => SEG, origem: "http://atlas.exemplo", proxyConfiavel: false, endereco: "0.0.0.0" }), /https/);
});

test("sair fecha a sessão", async () => {
  const id = await armazem.abrirSessao("ana", false);
  assert.equal((await pedir("/entrada/sair", { metodo: "POST", cookie: id, cabecalhos: { origin: ORIGEM } })).status, 200);
  assert.equal((await pedir("/a/api/x", { cookie: id })).status, 401);
});

test("primeiro acesso pela tela: só com a entrada local, sem proxy e sem https; sem código", async () => {
  let criado: string | null = null;
  const vazio: Armazem = { ...armazem, async haContas() { return criado !== null; }, async criarPrimeiroAdmin(nome, senha) { if (senha.length < 12) throw new Error("curta"); criado = nome; } };
  const sobe = async (o: Partial<Parameters<typeof criarEntrada>[0]>) => {
    const s = criarEntrada({ armazem: vazio, registro: () => [], segredo: () => SEG, origem: ORIGEM, proxyConfiavel: false, endereco: "127.0.0.1", ...o });
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    return { s, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
  };
  const post = (url: string, origem: string) => fetch(`${url}/entrada/primeiro-admin`, { method: "POST", headers: { origin: origem, "content-type": "application/json" }, body: JSON.stringify({ nome: "ana", senha: "senha bem comprida" }) });
  const proxy = await sobe({ proxyConfiavel: true });
  assert.equal((await post(proxy.url, ORIGEM)).status, 403);
  assert.equal((await (await fetch(`${proxy.url}/entrada/estado`)).json()).pela_tela, false);
  proxy.s.closeAllConnections(); proxy.s.close();
  const loc = await sobe({});
  assert.equal((await (await fetch(`${loc.url}/entrada/estado`)).json()).pela_tela, true);
  assert.equal((await post(loc.url, ORIGEM)).status, 200);
  assert.equal(criado, "ana");
  assert.equal((await post(loc.url, ORIGEM)).status, 404);
  loc.s.closeAllConnections(); loc.s.close();
});


test("preferências: o papel e a Ponte da própria conta; a rota interna exige o segredo do pacote Atlas", async () => {
  const id = await armazem.abrirSessao("ana", false);
  const post = (rota: string, corpo: any, h: Record<string, string> = {}) => pedir(rota, { metodo: "POST", cookie: id, cabecalhos: { origin: ORIGEM, "content-type": "application/json", ...h }, corpo: JSON.stringify(corpo) });
  assert.equal((await post("/entrada/preferencias", { funcao: "dev", ponte: ["missoes", "transmissao"] })).status, 200);
  const eu = JSON.parse((await pedir("/entrada/eu", { cookie: id })).corpo);
  assert.equal(eu.funcao, "dev"); assert.equal(eu.papel, "operador"); assert.deepEqual(eu.ponte, ["missoes", "transmissao"]);
  assert.equal((await post("/entrada/preferencias", { funcao: "astronauta" })).status, 400);
  assert.equal((await post("/entrada/preferencias", { ponte: ["<script>"] })).status, 400);
  const interno = (h: Record<string, string>) => pedir("/entrada/interno/preferencias", { metodo: "POST", cabecalhos: { "content-type": "application/json", ...h }, corpo: JSON.stringify({ conta: "ana", funcao: "arquiteto" }) });
  assert.equal((await interno({})).status, 401);
  assert.equal((await interno({ "x-atlas-entrada": "errado" })).status, 403);
  assert.equal((await interno({ "x-atlas-entrada": SEG })).status, 200);
  assert.equal(JSON.parse((await pedir("/entrada/eu", { cookie: id })).corpo).funcao, "arquiteto");
});

test("preferências por pacote: o papel do pacote vence o geral; pacote que a conta não vê é recusado; limpar volta ao geral", async () => {
  const id = await armazem.abrirSessao("ana", false);
  const post = (corpo: any) => pedir("/entrada/preferencias", { metodo: "POST", cookie: id, cabecalhos: { origin: ORIGEM, "content-type": "application/json" }, corpo: JSON.stringify(corpo) });
  const eu = async (q = "") => JSON.parse((await pedir(`/entrada/eu${q}`, { cookie: id })).corpo);
  assert.equal((await post({ funcao: "devops", ponte: null })).status, 200);
  assert.equal((await post({ funcao: "dev", pacote: "a" })).status, 200);
  assert.deepEqual(await eu("?pacote=a"), { nome: "ana", papel: "operador", funcao: "dev", ponte: null, funcao_geral: "devops", do_pacote: true, tema: null });
  assert.equal((await eu()).funcao, "devops");
  assert.equal((await post({ funcao: "dev", pacote: "b" })).status, 403);
  assert.equal((await post({ funcao: "dev", pacote: "../x" })).status, 400);
  assert.equal((await pedir("/entrada/eu?pacote=b", { cookie: id })).status, 403);
  assert.equal((await post({ pacote: "a", limpar: true })).status, 200);
  assert.deepEqual(await eu("?pacote=a"), { nome: "ana", papel: "operador", funcao: "devops", ponte: null, funcao_geral: "devops", do_pacote: false, tema: null });
  const interno = pedir("/entrada/interno/preferencias", { metodo: "POST", cabecalhos: { "content-type": "application/json", "x-atlas-entrada": SEG }, corpo: JSON.stringify({ conta: "ana", funcao: "techlead", pacote: "a" }) });
  assert.equal((await interno).status, 200);
  assert.equal((await eu("?pacote=a")).funcao, "techlead");
  assert.equal((await eu()).funcao, "devops");
});

test("rota interna eu: o papel de uma conta num pacote, só com o segredo do pacote Atlas", async () => {
  const ler = (h: Record<string, string>, qs: string) => pedir(`/entrada/interno/eu${qs}`, { cabecalhos: h });
  assert.equal((await ler({}, "?conta=ana")).status, 401);
  assert.equal((await ler({ "x-atlas-entrada": "errado" }, "?conta=ana")).status, 403);
  assert.equal((await ler({ "x-atlas-entrada": SEG }, "?conta=../x")).status, 400);
  const r = await ler({ "x-atlas-entrada": SEG }, "?conta=ana&pacote=a");
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(r.corpo)).sort(), ["do_pacote", "funcao", "funcao_geral", "ponte"]);
});

test("revisão: o core cai no meio da transmissão e a entrada fecha a conexão do navegador (ele reconecta)", async () => {
  const id = await armazem.abrirSessao("ana", false);
  const fechou = await new Promise<boolean>((ok) => {
    const r = request(base + "/a/core/sse-cai", { headers: { cookie: `atlas_sessao=${id}` } }, (res) => {
      res.on("data", () => {});
      res.on("close", () => ok(true));
      res.on("end", () => ok(true));
    });
    r.on("error", () => ok(true));
    r.end();
    setTimeout(() => { r.destroy(); ok(false); }, 2000);
  });
  assert.equal(fechou, true);
});

test("as páginas da entrada usam a letra do tema também nos botões e campos", async () => {
  assert.match((await pedir("/entrada/login.css")).corpo, /button, input, select, textarea \{ font-family: inherit; \}/);
});

test("entregas entre pacotes: só com o segredo do pacote Atlas, nunca com a sessão de uma pessoa", async () => {
  const id = await armazem.abrirSessao("adm", false);
  for (const rota of ["/entrada/interno/entregas", "/entrada/interno/entregas/conferir"]) {
    const ir = (h: Record<string, string>, corpo = "{}") => pedir(rota, { metodo: "POST", cookie: id, cabecalhos: { "content-type": "application/json", origin: ORIGEM, ...h }, corpo });
    assert.equal((await ir({})).status, 401);
    assert.equal((await ir({ "x-atlas-entrada": "errado" })).status, 403);
    const certo = await ir({ "x-atlas-entrada": SEG });   // corpo vazio: passa do segredo e para na conferência
    assert.deepEqual([certo.status, JSON.parse(certo.corpo).erro], rota.endsWith("conferir") ? [403, "esta conta não existe ou está desativada"] : [400, "diga o número da aprovação"]);
  }
  assert.equal((await pedir("/a/core/interno/pedidos", { metodo: "POST", cookie: id, cabecalhos: { origin: ORIGEM }, corpo: "{}" })).status, 404);
});

test("proxy por endereço (issue #19): de quem não é o proxy, X-Forwarded-For e X-Forwarded-Proto não valem", async () => {
  const sobe = async (proxyConfiavel: any) => {
    const s = criarEntrada({ armazem, registro: () => [], segredo: () => SEG, origem: ORIGEM, proxyConfiavel, endereco: "127.0.0.1" });
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    return { s, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
  };
  const login = (url: string, nome: string, senha: string, h: Record<string, string>) =>
    fetch(`${url}/entrada/login`, { method: "POST", headers: { origin: ORIGEM, "content-type": "application/json", ...h }, body: JSON.stringify({ nome, senha }) });
  // Seis contas diferentes (o bloqueio por conta não entra), cada tentativa com um IP inventado.
  const tenta = async (url: string) => { let ultimo = 0; for (let i = 0; i < 6; i++) ultimo = (await login(url, `ninguem${i}`, "errada errada", { "x-forwarded-for": `198.51.100.${i}` })).status; return ultimo; };

  const deFora = await sobe((a: string | undefined) => a === "192.0.2.10");   // o proxy é outro; esta conexão vem de 127.0.0.1
  const ok = await login(deFora.url, "ana", "senha da ana 123", { "x-forwarded-proto": "https" });
  assert.equal(ok.status, 200);
  assert.doesNotMatch(String(ok.headers.get("set-cookie")), /Secure/, "sem vir do proxy, o https dito no cabeçalho não vale");
  assert.equal(await tenta(deFora.url), 429, "o IP inventado não escapa do bloqueio: vale o endereço da conexão");
  deFora.s.closeAllConnections(); deFora.s.close();

  const doProxy = await sobe("1");   // a própria máquina é o proxy
  assert.equal(await tenta(doProxy.url), 401, "do proxy, vale o último endereço que ele acrescentou");
  const viaProxy = await login(doProxy.url, "ana", "senha da ana 123", { "x-forwarded-proto": "https" });
  assert.match(String(viaProxy.headers.get("set-cookie")), /Secure/);
  doProxy.s.closeAllConnections(); doProxy.s.close();
});

test("ATLAS_ENTRADA_PROXY_CONFIAVEL com valor inválido impede a partida", () => {
  assert.throws(() => criarEntrada({ armazem, registro: () => [], segredo: () => SEG, origem: ORIGEM, proxyConfiavel: "sim" as any, endereco: "127.0.0.1" }), /ATLAS_ENTRADA_PROXY_CONFIAVEL/);
});

test("enderecosDaEntrada: a própria máquina por padrão; uma lista escuta em cada endereço; 0.0.0.0 só sozinho", () => {
  assert.deepEqual(enderecosDaEntrada(undefined), ["127.0.0.1"]);
  assert.deepEqual(enderecosDaEntrada(""), ["127.0.0.1"]);
  assert.deepEqual(enderecosDaEntrada("0.0.0.0"), ["0.0.0.0"]);
  assert.deepEqual(enderecosDaEntrada(" 127.0.0.1 , 192.0.2.28,127.0.0.1 "), ["127.0.0.1", "192.0.2.28"]);
  assert.deepEqual(enderecosDaEntrada("localhost,2001:db8::28"), ["localhost", "2001:db8::28"]);
  for (const v of ["abc", "192.0.2.300", "0.0.0.0,127.0.0.1", "::,192.0.2.28", "127.0.0.1,,"]) {
    assert.throws(() => enderecosDaEntrada(v), /ATLAS_ENTRADA_ENDERECO/, v);
  }
});

test("entrada em dois endereços (a máquina e a rede): pede origem https e aceita a escrita da própria máquina", () => {
  assert.throws(() => criarEntrada({ armazem, registro: () => [], segredo: () => SEG, origem: "http://atlas.exemplo", proxyConfiavel: "192.0.2.10", endereco: "127.0.0.1,192.0.2.28" }), /https/);
  const s = criarEntrada({ armazem, registro: () => [], segredo: () => SEG, origem: "https://atlas.exemplo", proxyConfiavel: "192.0.2.10", endereco: "127.0.0.1,192.0.2.28" });
  s.close();
  const o = origensDaEntrada("https://atlas.exemplo", "127.0.0.1,192.0.2.28", 8780);
  assert.ok(o.has("https://atlas.exemplo") && o.has("http://localhost:8780") && o.has("http://127.0.0.1:8780"));
  assert.ok(!origensDaEntrada("https://atlas.exemplo", "192.0.2.28", 8780).has("http://localhost:8780"));
});

test("new version: only the administrator sees it, postpones, checks and changes the settings", async () => {
  const feito: any[] = [];
  const atualizacao: any = {
    async ver(conta: string) { return { atual: "0.1.0", conta }; }, async rodada() {},
    async procurar() { feito.push("procurar"); },
    async adiar(conta: string, versao: string) { if (versao !== "0.2.0") throw new Error("essa não é a versão oferecida"); feito.push([conta, versao]); },
    async configurar(m: any) { feito.push(m); },
    async instalar(conta: string, versao: string, quando: string) { feito.push(["instalar", conta, versao, quando]); }, async cancelar() { feito.push("cancelar"); },
    async andamento() { return { fase: "preparando" }; },
  };
  const s = criarEntrada({ armazem, registro: () => [], segredo: () => SEG, origem: ORIGEM, proxyConfiavel: false, endereco: "127.0.0.1", atualizacao });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const antes = base; base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
  try {
    const adm = await armazem.abrirSessao("adm", false), ana = await armazem.abrirSessao("ana", false);
    const post = (rota: string, cookie: string, corpo: object = {}, origin = ORIGEM) => pedir(rota, { metodo: "POST", cookie, cabecalhos: { origin, "content-type": "application/json" }, corpo: JSON.stringify(corpo) });
    assert.equal((await pedir("/entrada/atualizacao")).status, 401);
    assert.equal((await pedir("/entrada/atualizacao", { cookie: ana })).status, 403);
    assert.equal((await pedir("/entrada/atualizacao/andamento", { cookie: ana })).status, 403);
    for (const r of ["procurar", "depois", "config", "instalar", "cancelar"]) assert.equal((await post(`/entrada/atualizacao/${r}`, ana, { versao: "0.2.0" })).status, 403);
    assert.equal((await post("/entrada/atualizacao/procurar", adm, {}, "http://mal.exemplo")).status, 403);
    assert.deepEqual(feito, []);
    assert.deepEqual(JSON.parse((await pedir("/entrada/atualizacao", { cookie: adm })).corpo), { atual: "0.1.0", conta: "adm" });
    assert.equal((await post("/entrada/atualizacao/procurar", adm)).status, 200);
    assert.equal((await post("/entrada/atualizacao/depois", adm, { versao: "0.2.0" })).status, 200);
    assert.equal((await post("/entrada/atualizacao/depois", adm, { versao: "9.9.9" })).status, 400);
    assert.equal((await post("/entrada/atualizacao/config", adm, { ligada: false, canal: "beta", outro: 1 })).status, 200);
    assert.deepEqual(feito, ["procurar", ["adm", "0.2.0"], { ligada: false, canal: "beta" }]);
    // Updating: a signed-in administrator, from the known address. A terminal key (what an AI in a terminal has) opens nothing here.
    feito.length = 0;
    assert.equal((await pedir("/entrada/atualizacao/instalar", { metodo: "POST", cabecalhos: { origin: ORIGEM, authorization: "Bearer x" }, corpo: "{}" })).status, 401);
    assert.equal((await post("/entrada/atualizacao/instalar", adm, { versao: "0.2.0", quando: "agora" }, "http://mal.exemplo")).status, 403);
    assert.deepEqual(feito, []);
    assert.equal((await post("/entrada/atualizacao/instalar", adm, { versao: "0.2.0", quando: "agora" })).status, 200);
    assert.equal((await post("/entrada/atualizacao/cancelar", adm)).status, 200);
    assert.deepEqual(JSON.parse((await pedir("/entrada/atualizacao/andamento", { cookie: adm })).corpo), { andamento: { fase: "preparando" } });
    assert.deepEqual(feito, [["instalar", "adm", "0.2.0", "agora"], "cancelar"]);
  } finally { base = antes; s.closeAllConnections(); s.close(); }
});
