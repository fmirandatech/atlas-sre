/** As rotas internas do core para o pedido entre pacotes, com banco e missões de mentira. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { pedidoInterno, type DepsPedidos } from "../src/core/pedidos-rotas.ts";

function montar(extra: Partial<DepsPedidos> = {}) {
  const criadas: any[] = [], eventos: any[] = [], porChave = new Map<string, number>();
  const d: DepsPedidos = {
    agentes: () => [{ id: "revisor", nome: "Revisor", autonomiaMax: "plano" }],
    aprovacao: async (id) => id === 12 ? { categoria: "missao-em-pacote", estado: "aprovada", conta: "ana", decidida_em: new Date(), missao_id: 3, pedido: { pacote: "loja", agente: "revisor", modo: "plano", pedido: "x" } as any } : undefined,
    missaoDaChave: async (c) => porChave.has(c) ? { id: porChave.get(c)!, agente: "revisor", pedido: "revise o MR" } : null,
    criarMissao: async (n) => { const ja = porChave.get(n.pedido_chave!); if (ja) return ja; criadas.push(n); porChave.set(n.pedido_chave!, 40 + criadas.length); return 40 + criadas.length; },
    anotarPedido: async (id, dados) => { if (!eventos.some((e) => e[0] === id)) eventos.push([id, dados]); },
    ...extra,
  };
  return { d, criadas, eventos };
}
const corpo = { chave: "atlas:12", aprovacao: 12, origem: { tipo: "outro-pacote", pacote: "atlas", pacote_nome: "Atlas", missao: 3 }, agente: "revisor", modo: "plano", pedido: "revise o MR" };

test("conferir devolve o modo já limitado pelo teto, ou o motivo da recusa", async () => {
  const { d } = montar();
  const r = await pedidoInterno(d, "POST", "/interno/pedidos/conferir", { agente: "revisor", modo: "auto", pedido: "x" });
  assert.equal(r?.status, 200); assert.equal((r!.corpo as any).modo, "plano");
  assert.equal((await pedidoInterno(d, "POST", "/interno/pedidos/conferir", { agente: "nada", pedido: "x" }))?.status, 400);
});

test("a origem só mostra aprovação que pode ser entregue", async () => {
  const { d } = montar();
  const r = await pedidoInterno(d, "GET", "/interno/pedidos/aprovado/12", {});
  assert.equal(r?.status, 200);
  assert.deepEqual([(r!.corpo as any).conta, (r!.corpo as any).missao, (r!.corpo as any).pedido.pacote], ["ana", 3, "loja"]);
  assert.equal((await pedidoInterno(d, "GET", "/interno/pedidos/aprovado/99", {}))?.status, 409);
});

test("abrir: cria pela chave, registra de onde veio, e a repetição devolve a mesma missão", async () => {
  const { d, criadas, eventos } = montar();
  const um = await pedidoInterno(d, "POST", "/interno/pedidos", corpo), dois = await pedidoInterno(d, "POST", "/interno/pedidos", corpo);
  assert.deepEqual([um?.status, (um!.corpo as any).id, (dois!.corpo as any).id], [201, 41, 41]);
  assert.deepEqual(criadas, [{ pedido: "revise o MR", agente: "revisor", autonomia: "plano", origem: "outro-pacote", pedido_chave: "atlas:12" }]);
  assert.equal(eventos.length, 1);
  assert.deepEqual(eventos[0][1], { sentido: "recebido", origem: corpo.origem, agente: "revisor", agente_nome: "Revisor", modo: "plano", modo_nome: "planeja, você aprova, depois executa (plan mode + aprovação)", aprovacao: 12 });
});

test("repetir a entrega acha a missão já aberta mesmo se o agente saiu do pacote nesse meio tempo, e completa a trilha", async () => {
  const { d, eventos } = montar({ agentes: () => [], missaoDaChave: async () => ({ id: 41, agente: "revisor", pedido: "revise o MR" }) });
  const r = await pedidoInterno(d, "POST", "/interno/pedidos", corpo);
  assert.deepEqual([r?.status, (r!.corpo as any).id], [201, 41]);
  assert.equal(eventos[0][1].agente, "revisor");
});

test("abrir confere de novo no destino: livre e chave malfeita não passam", async () => {
  const { d, criadas } = montar();
  assert.equal((await pedidoInterno(d, "POST", "/interno/pedidos", { ...corpo, modo: "livre" }))?.status, 400);
  assert.equal((await pedidoInterno(d, "POST", "/interno/pedidos", { ...corpo, chave: "" }))?.status, 400);
  assert.equal((await pedidoInterno(d, "POST", "/interno/pedidos", { ...corpo, origem: undefined }))?.status, 400);
  assert.equal(criadas.length, 0);
});

test("outra rota interna não é daqui", async () => assert.equal(await pedidoInterno(montar().d, "GET", "/interno/outra", {}), null));

test("a chave pode ser o identificador do cartão; uma missão já aberta com outro agente ou texto não é devolvida", async () => {
  const uuid = "atlas:0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f";
  const { d } = montar();
  assert.equal((await pedidoInterno(d, "POST", "/interno/pedidos", { ...corpo, chave: uuid }))?.status, 201);
  const outra = montar({ missaoDaChave: async () => ({ id: 41, agente: "outro", pedido: "outra coisa" }) });
  const r = await pedidoInterno(outra.d, "POST", "/interno/pedidos", { ...corpo, chave: uuid });
  assert.equal(r?.status, 409); assert.match((r!.corpo as any).erro, /outra missão/);
});

test("erro permanente ao criar a missão volta como recusa com o motivo, não como 'fora do ar'", async () => {
  const { d } = montar({ criarMissao: async () => { throw new Error("o motor claude não está configurado nesta instalação"); } });
  const r = await pedidoInterno(d, "POST", "/interno/pedidos", corpo);
  assert.equal(r?.status, 422); assert.match((r!.corpo as any).erro, /não está configurado/);
});

test("teto auto-nao-prod: a entrega aceita o modo que o cartão já mostrou limitado", async () => {
  const { d } = montar({ agentes: () => [{ id: "revisor", nome: "Revisor", autonomiaMax: "auto-nao-prod" }] });
  assert.equal((await pedidoInterno(d, "POST", "/interno/pedidos", { ...corpo, modo: "auto-nao-prod" }))?.status, 201);
});
