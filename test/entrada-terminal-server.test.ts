/** As rotas do terminal na entrada: conectar, a chave e o que ela alcança (e o que não alcança). */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, request, type Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { criarEntrada, type Armazem } from "../src/entrada/server.ts";
import { rotaDoTerminal } from "../src/entrada/terminal-rotas.ts";

let desconectada = false;
const SEG = "cd".repeat(32), ORIGEM = "http://localhost:1", CHAVE = "atl_" + "k".repeat(43);
const contas: any = { ana: { nome: "ana", papel: "operador", pacotes: ["a"], ativa: true } };
let entrada: Server, core: Server, base = "", recebidos: any[] = [];

const conexoes = new Map<string, any>();
const terminais = {
  async criarConexao(nome: string) { const codigo = `ABC-${String(conexoes.size).padStart(3, "2")}`; conexoes.set(codigo, { nome, troca: "t".repeat(42) + conexoes.size }); return { codigo, troca: conexoes.get(codigo).troca, expira_em: "x" }; },
  async verConexao(codigo: string) { const c = conexoes.get(codigo); return c && !c.conta ? { nome: c.nome, ip: "192.0.2.9", criada_em: "agora" } : null; },
  async confirmarConexao(conta: string, codigo: string) { const c = conexoes.get(codigo); if (!c || c.conta) return null; c.conta = conta; return c.nome; },
  async trocar(troca: string) { const c = [...conexoes.values()].find((x) => x.troca === troca); if (!c) return { estado: "invalida" as const }; if (!c.conta) return { estado: "esperando" as const }; if (c.entregue) return { estado: "invalida" as const }; c.entregue = true; return { estado: "pronta" as const, chave: CHAVE, conta: c.conta }; },
  async contaDaChave(chave: string) { return chave === CHAVE && !desconectada ? { conta: contas.ana, terminal: "notebook" } : null; },
  async listarTerminais() { return [{ id: 1, nome: "notebook", criado_em: "x", usado_em: "y" }]; },
  async revogarTerminal(_c: string, id: number) { return id === 1; },
  async revogarChave(chave: string) { if (chave === CHAVE) desconectada = true; return chave === CHAVE; },
};
const sessoes = new Map([["S".repeat(43), "ana"]]);
const armazem = { async sessaoValida(id: string) { const n = sessoes.get(id); return n ? contas[n] : null; }, async evento() {}, async contaAtiva(n: string) { return contas[n] ?? null; },
  async haContas() { return true; }, async lerPreferencias() { return { funcao: null, ponte: null, pacotes: {} }; } } as unknown as Armazem;

function pedir(caminho: string, o: { metodo?: string; h?: Record<string, string>; corpo?: unknown; cookie?: boolean } = {}): Promise<{ s: number; h: any; c: any }> {
  return new Promise((ok, erro) => {
    const r = request(base + caminho, { method: o.metodo ?? "GET", headers: { ...(o.cookie ? { cookie: `atlas_sessao=${"S".repeat(43)}` } : {}), ...(o.corpo ? { "content-type": "application/json" } : {}), ...(o.h ?? {}) } }, (res) => {
      let t = ""; res.on("data", (d) => (t += d)); res.on("end", () => { let c: any = t; try { c = JSON.parse(t); } catch { /* html */ } ok({ s: res.statusCode!, h: res.headers, c }); });
    });
    r.on("error", erro); r.end(o.corpo ? JSON.stringify(o.corpo) : undefined);
  });
}
const comChave = { authorization: `Bearer ${CHAVE}` };

before(async () => {
  core = createServer((req, res) => { let t = ""; req.on("data", (d) => (t += d)); req.on("end", () => { recebidos.push({ url: req.url, m: req.method, h: req.headers, corpo: t }); res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}'); }); });
  await new Promise<void>((r) => core.listen(0, "127.0.0.1", r));
  const porta = (core.address() as AddressInfo).port, pasta = mkdtempSync(join(tmpdir(), "term-"));
  const regs = ["a", "b"].map((id) => ({ id, nome: id.toUpperCase(), pasta, banco: id, porta_core: porta, porta_web: porta, atras_da_entrada: true }));
  entrada = criarEntrada({ armazem, terminais, registro: () => regs, segredo: () => SEG, origem: ORIGEM, proxyConfiavel: false, endereco: "127.0.0.1" } as any);
  await new Promise<void>((r) => entrada.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(entrada.address() as AddressInfo).port}`;
});
after(() => { entrada.closeAllConnections(); core.closeAllConnections(); entrada.close(); core.close(); });

test("rotaDoTerminal: só a lista fixa, e cada uma vira uma rota interna do core", () => {
  assert.deepEqual(rotaDoTerminal("GET", "/entrada/terminal/eu"), { tipo: "eu" });
  assert.deepEqual(rotaDoTerminal("GET", "/entrada/terminal/pacotes"), { tipo: "pacotes" });
  assert.deepEqual(rotaDoTerminal("GET", "/entrada/terminal/pacotes/a/missoes/12"), { tipo: "core", pacote: "a", caminho: "/interno/terminal/missoes/12" });
  assert.deepEqual(rotaDoTerminal("POST", "/entrada/terminal/pacotes/a/pedidos"), { tipo: "core", pacote: "a", caminho: "/interno/terminal/pedidos" });
  for (const [m, c] of [["POST", "/entrada/terminal/pacotes/a/missoes"], ["GET", "/entrada/terminal/pacotes/a/aprovacoes"], ["POST", "/entrada/terminal/pacotes/a/aprovacoes/3"], ["GET", "/entrada/terminal/pacotes/../missoes"], ["GET", "/entrada/terminal/pacotes/a/missoes/12/trilha"], ["DELETE", "/entrada/terminal/pacotes/a/pedidos/1"]])
    assert.equal(rotaDoTerminal(m, c), null, `${m} ${c}`);
});

test("conectar: o programa pede o código sem login; a troca espera a confirmação e entrega a chave uma vez", async () => {
  const c = await pedir("/entrada/terminal/conexoes", { metodo: "POST", corpo: { nome: "notebook" } });
  assert.equal(c.s, 200); assert.equal(c.c.endereco, `${ORIGEM}/entrada/conectar`);
  assert.equal((await pedir("/entrada/terminal/conexoes/troca", { metodo: "POST", corpo: { troca: c.c.troca } })).s, 202);
  // a tela: sem sessão vai ao login e volta; com sessão, confirma (e só da própria origem)
  const sem = await pedir("/entrada/conectar", { h: { accept: "text/html" } });
  assert.deepEqual([sem.s, sem.h.location], [302, "/entrada/login?volta=%2Fentrada%2Fconectar"]);
  assert.equal((await pedir("/entrada/conectar", { cookie: true, h: { accept: "text/html" } })).s, 200);
  // antes de confirmar, a pessoa vê de onde veio o pedido e com que conta o terminal vai agir
  const ver = await pedir(`/entrada/conectar/ver?codigo=${encodeURIComponent(c.c.codigo)}`, { cookie: true });
  assert.deepEqual(ver.c, { nome: "notebook", ip: "192.0.2.9", criada_em: "agora", conta: "ana", ip_deste_navegador: "127.0.0.1" });
  assert.equal((await pedir(`/entrada/conectar/ver?codigo=${encodeURIComponent(c.c.codigo)}`)).s, 401);
  assert.equal((await pedir("/entrada/conectar", { metodo: "POST", cookie: true, h: { origin: "https://mal.exemplo" }, corpo: { codigo: c.c.codigo } })).s, 403);
  const ok = await pedir("/entrada/conectar", { metodo: "POST", cookie: true, h: { origin: ORIGEM }, corpo: { codigo: c.c.codigo } });
  assert.deepEqual([ok.s, ok.c.nome], [200, "notebook"]);
  const t = await pedir("/entrada/terminal/conexoes/troca", { metodo: "POST", corpo: { troca: c.c.troca } });
  assert.deepEqual([t.s, t.c.chave, t.c.conta], [200, CHAVE, "ana"]);
  assert.equal((await pedir("/entrada/terminal/conexoes/troca", { metodo: "POST", corpo: { troca: c.c.troca } })).s, 410);
});

test("código errado cinco vezes bloqueia a conta por um tempo", async () => {
  let ultimo = 0;
  for (let i = 0; i < 6; i++) ultimo = (await pedir("/entrada/conectar/ver?codigo=ZZZ-ZZZ", { cookie: true })).s;   // olhar também conta
  assert.equal(ultimo, 429);
});

test("a chave abre só as rotas do terminal; o cookie não abre as rotas do terminal", async () => {
  assert.equal((await pedir("/entrada/terminal/pacotes")).s, 401);
  assert.equal((await pedir("/entrada/terminal/pacotes", { cookie: true })).s, 401);
  assert.equal((await pedir("/entrada/terminal/pacotes", { h: { authorization: "Bearer atl_errada" } })).s, 401);
  assert.deepEqual((await pedir("/entrada/terminal/pacotes", { h: comChave })).c, { pacotes: [{ id: "a", nome: "A" }] });
  assert.deepEqual((await pedir("/entrada/terminal/eu", { h: comChave })).c, { conta: "ana", terminal: "notebook" });
  for (const [m, c] of [["GET", "/a/core/missoes"], ["POST", "/a/core/aprovacoes/1"], ["GET", "/entrada/contas"], ["GET", "/entrada/terminais"], ["POST", "/entrada/conectar"], ["GET", "/a/"], ["GET", "/entrada/terminal/pacotes/a/aprovacoes"]])
    assert.ok([401, 404].includes((await pedir(c, { metodo: m, h: { ...comChave, origin: ORIGEM }, corpo: m === "POST" ? {} : undefined })).s), `${m} ${c}`);
  assert.deepEqual(recebidos, [], "nada chegou a um pacote");
});

test("a chave nunca segue para um pacote, nem por engano", async () => {
  recebidos = [];
  const sessaoDaAna = { cookie: true, h: { ...comChave, accept: "application/json" } };
  await pedir("/a/core/missoes", sessaoDaAna);
  assert.equal(recebidos.length, 1);
  assert.equal(recebidos[0].h.authorization, undefined);
});

test("pelo terminal, o core recebe a conta e o nome do terminal; pacote alheio e inexistente dão a mesma recusa", async () => {
  recebidos = [];
  assert.equal((await pedir("/entrada/terminal/pacotes/a/missoes/7", { h: comChave })).s, 200);
  const p = await pedir("/entrada/terminal/pacotes/a/pedidos", { metodo: "POST", h: comChave, corpo: { tipo: "abrir", agente: "x", pedido: "y" } });
  assert.equal(p.s, 200);
  assert.deepEqual(recebidos.map((r) => [r.m, r.url, r.h["x-atlas-conta"], r.h["x-atlas-terminal"], r.h["x-atlas-entrada"]]),
    [["GET", "/interno/terminal/missoes/7", "ana", "notebook", SEG], ["POST", "/interno/terminal/pedidos", "ana", "notebook", SEG]]);
  assert.deepEqual(JSON.parse(recebidos[1].corpo), { tipo: "abrir", agente: "x", pedido: "y" });
  const alheio = await pedir("/entrada/terminal/pacotes/b/missoes", { h: comChave }), nada = await pedir("/entrada/terminal/pacotes/zz/missoes", { h: comChave });
  assert.equal(alheio.s, 404); assert.deepEqual(alheio.c, nada.c);
});

test("terminais conectados: cada conta vê e revoga os seus, pela tela", async () => {
  assert.equal((await pedir("/entrada/terminais")).s, 401);
  assert.equal((await pedir("/entrada/terminais", { cookie: true })).c.terminais.length, 1);
  assert.equal((await pedir("/entrada/terminais/1/revogar", { metodo: "POST", cookie: true, h: { origin: ORIGEM }, corpo: {} })).s, 200);
  assert.equal((await pedir("/entrada/terminais/9/revogar", { metodo: "POST", cookie: true, h: { origin: ORIGEM }, corpo: {} })).s, 404);
});

test("o terminal se desconecta sozinho: a chave dele deixa de valer", async () => {
  assert.equal((await pedir("/entrada/terminal/desconectar", { metodo: "POST", h: comChave, corpo: {} })).s, 200);
  assert.equal((await pedir("/entrada/terminal/pacotes", { h: comChave })).s, 401);
  desconectada = false;
});

test("mensageiro: only a package with its own secret calls the entrada, and only for itself", async () => {
  for (const rota of ["/entrada/interno/mensageiro/enviar", "/entrada/interno/mensageiro/avisar"]) {
    assert.equal((await pedir(rota, { metodo: "POST", corpo: { chave: "x" } })).s, 401);
    assert.equal((await pedir(rota, { metodo: "POST", h: { "x-atlas-pacote": "a", "x-atlas-entrada": "errado" }, corpo: { chave: "x" } })).s, 403);
    assert.equal((await pedir(rota, { metodo: "POST", h: { "x-atlas-pacote": "a", "x-atlas-entrada": SEG }, corpo: { chave: "x" } })).s, 400);   // past the secret: malformed key
    assert.equal((await pedir(rota, { metodo: "POST", cookie: true, h: { origin: ORIGEM }, corpo: { chave: "x" } })).s, 401);   // a person's session is not a package
  }
});
