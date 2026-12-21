/** A entrega de um pedido aprovado de um pacote a outro, pela entrada, com os cores de mentira. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { conferirEntrega, entregar, chamarCore, type DepsEntrega } from "../src/entrada/entregas.ts";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const regs = ["atlas", "loja", "outro"].map((id, i) => ({ id, nome: id === "loja" ? "Loja" : id, pasta: "/p", banco: id, porta_core: 9000 + i, porta_web: 9100 + i, atras_da_entrada: true }));
const contas: any = { ana: { nome: "ana", papel: "operador", pacotes: ["atlas", "loja"], ativa: true }, adm: { nome: "adm", papel: "admin", pacotes: [], ativa: true } };
const cartao = { pacote: "loja", pacote_nome: "Loja", agente: "revisor", agente_nome: "Revisor", modo: "propoe", modo_nome: "pergunta", pedido: "revise o MR" };

function montar(o: { aprovado?: any; destino?: any; contas?: any; regs?: any } = {}) {
  const chamadas: any[] = [];
  const d: DepsEntrega = {
    registro: () => o.regs ?? regs, origem: "http://localhost:8780",
    conta: async (n) => (o.contas ?? contas)[n] ?? null,
    core: async (p, metodo, caminho, corpo, conta) => {
      chamadas.push({ p: p.id, metodo, caminho, corpo, conta });
      if (caminho.startsWith("/interno/pedidos/aprovado/")) return o.aprovado ?? { status: 200, corpo: { conta: "ana", missao: 3, pedido: cartao } };
      if (caminho === "/interno/pedidos/conferir") return o.destino ?? { status: 200, corpo: { agente: "revisor", agente_nome: "Revisor", modo: "plano", modo_nome: "planeja", pedido: "x" } };
      return o.destino ?? { status: 201, corpo: { id: 7 } };
    },
  };
  return { d, chamadas };
}

test("conferir: junta o pacote ao que o destino conferiu", async () => {
  const { d, chamadas } = montar();
  const r = await conferirEntrega(d, { conta: "ana", pacote: "loja", agente: "revisor", modo: "auto", pedido: "x" });
  assert.deepEqual(r, { status: 200, corpo: { pacote: "loja", pacote_nome: "Loja", agente: "revisor", agente_nome: "Revisor", modo: "plano", modo_nome: "planeja", pedido: "x" } });
  assert.deepEqual(chamadas[0], { p: "loja", metodo: "POST", caminho: "/interno/pedidos/conferir", corpo: { agente: "revisor", modo: "auto", pedido: "x" }, conta: "ana" });
});

test("pacote fora da conta e pacote que não existe dão a mesma recusa, sem chamar o destino", async () => {
  const { d, chamadas } = montar();
  const fora = await conferirEntrega(d, { conta: "ana", pacote: "outro" }), nao = await conferirEntrega(d, { conta: "ana", pacote: "zzz" });
  assert.equal(fora.status, 404); assert.deepEqual(fora, nao);
  assert.equal((await conferirEntrega(d, { conta: "ninguem", pacote: "loja" })).status, 403);
  assert.equal(chamadas.length, 0);
});

test("entregar: vai o que está no cartão, com a conta de quem aprovou; volta só número e link", async () => {
  const { d, chamadas } = montar();
  const r = await entregar(d, "atlas", 12);
  assert.deepEqual(r, { status: 201, corpo: { id: 7, pacote_nome: "Loja", link: "http://localhost:8780/loja/#missao-7" } });
  assert.deepEqual(chamadas[1], { p: "loja", metodo: "POST", caminho: "/interno/pedidos", conta: "ana",
    corpo: { chave: "atlas:12", aprovacao: 12, origem: { tipo: "outro-pacote", pacote: "atlas", pacote_nome: "atlas", missao: 3 }, agente: "revisor", modo: "propoe", pedido: "revise o MR" } });
});

test("sem aprovação válida, nada chega ao destino", async () => {
  const { d, chamadas } = montar({ aprovado: { status: 409, corpo: { erro: "este pedido não foi aprovado" } } });
  assert.deepEqual(await entregar(d, "atlas", 12), { status: 409, corpo: { erro: "este pedido não foi aprovado" } });
  assert.equal(chamadas.length, 1);
  for (const ruim of [0, -1, 1.5, NaN, "12; drop" as any, null as any]) assert.equal((await entregar(d, "atlas", ruim)).status, 400);
  assert.equal(chamadas.length, 1);
});

test("quem aprovou perdeu o acesso, ou a conta foi desativada: recusa", async () => {
  const sem = montar({ contas: { ana: { ...contas.ana, pacotes: ["atlas"] } } });
  assert.equal((await entregar(sem.d, "atlas", 12)).status, 404);
  const inativa = montar({ contas: {} });
  assert.equal((await entregar(inativa.d, "atlas", 12)).status, 403);
  assert.ok([...sem.chamadas, ...inativa.chamadas].every((c) => c.p === "atlas"));
});

test("destino fora do ar pede nova tentativa; recusa do destino não", async () => {
  const fora = await entregar(montar({ destino: { status: 0, corpo: null } }).d, "atlas", 12);
  assert.equal(fora.status, 502); assert.equal((fora.corpo as any).tentar, true);
  const caiu = await entregar(montar({ destino: { status: 503, corpo: { erro: "banco" } } }).d, "atlas", 12);
  assert.equal((caiu.corpo as any).tentar, true);
  assert.deepEqual(await entregar(montar({ destino: { status: 400, corpo: { erro: "sem esse agente" } } }).d, "atlas", 12), { status: 400, corpo: { erro: "sem esse agente" } });
  const semEntrada = await entregar(montar({ regs: regs.map((r) => ({ ...r, atras_da_entrada: r.id === "atlas" })) }).d, "atlas", 12);
  assert.equal(semEntrada.status, 409);
});

test("a chamada ao core leva o segredo e a conta; core parado vira status 0", async () => {
  let h: any, corpo = "";
  const s = createServer((req, res) => { h = { ...req.headers, url: req.url, m: req.method }; req.on("data", (x) => (corpo += x)); req.on("end", () => res.writeHead(201, { "content-type": "application/json" }).end('{"id":7}')); });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const porta = (s.address() as AddressInfo).port, core = chamarCore(() => "ab".repeat(32));
  const p = { ...regs[1], porta_core: porta };
  assert.deepEqual(await core(p, "POST", "/interno/pedidos", { a: 1 }, "ana"), { status: 201, corpo: { id: 7 } });
  assert.equal(h["x-atlas-entrada"], "ab".repeat(32)); assert.equal(h["x-atlas-conta"], "ana"); assert.equal(h.host, `127.0.0.1:${porta}`); assert.equal(corpo, '{"a":1}');
  s.closeAllConnections(); await new Promise((r) => s.close(r));
  assert.equal((await core(p, "GET", "/interno/x", undefined, null)).status, 0);
  assert.equal((await chamarCore(() => null)(p, "GET", "/interno/x", undefined, null)).status, 0);
});

test("só queda de rede ou do serviço pede nova tentativa; erro 500 do destino é recusa com o motivo", async () => {
  for (const s of [502, 503, 504]) assert.equal(((await entregar(montar({ destino: { status: s, corpo: null } }).d, "atlas", 12)).corpo as any).tentar, true, String(s));
  const quinhentos = await entregar(montar({ destino: { status: 500, corpo: { erro: "banco recusou" } } }).d, "atlas", 12);
  assert.equal((quinhentos.corpo as any).tentar, undefined); assert.match((quinhentos.corpo as any).erro, /banco recusou/);
});

test("a chave vem do identificador gravado no cartão", async () => {
  const comChave = montar({ aprovado: { status: 200, corpo: { conta: "ana", missao: 3, pedido: { ...cartao, chave: "0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f" } } } });
  await entregar(comChave.d, "atlas", 12);
  assert.equal(comChave.chamadas[1].corpo.chave, "atlas:0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f");
});
