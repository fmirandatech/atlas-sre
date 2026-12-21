/** As rotas internas do terminal no core: leitura, pedido com cartão e a trilha de cada chamada. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { terminalInterno, type DepsTerminal } from "../src/core/terminal-rotas.ts";
import { itemDoTerminal, textoEntrePacotes } from "../src/core/trilha.ts";

function montar(extra: Partial<DepsTerminal> = {}) {
  const trilha: any[] = [], pedidos: any[] = [];
  const d: DepsTerminal = {
    pacote: { id: "loja", nome: "Loja" }, origem: "https://atlas.exemplo",
    agentes: () => [{ id: "revisor", nome: "Revisor", autonomiaMax: "plano" }],
    missoes: async () => [{ id: 7, titulo: "revisar", estado: "concluida" }],
    missao: async (n) => n === 7 ? { id: 7, titulo: "revisar", estado: "rodando", autonomia: "propoe", pedido: "x", resultado: null, textos: ["oi"], pendentes: [] } : null,
    criarPedido: async (p) => { pedidos.push(p); return { id: 3, aprovacao: 9 }; },
    pedido: async (id, conta) => id === 3 && conta === "ana" ? { id: 3, tipo: "abrir", estado: "pendente", missao_id: null, motivo: null } : null,
    registrarTrilha: async (x) => { trilha.push(x); },
    ...extra,
  };
  return { d, trilha, pedidos };
}
const quem = { conta: "ana", terminal: "notebook" };

test("leitura: missões e uma missão, cada chamada na trilha do pacote com a conta e o terminal", async () => {
  const { d, trilha } = montar();
  assert.equal((await terminalInterno(d, "GET", "/interno/terminal/missoes", {}, quem))?.status, 200);
  const m = await terminalInterno(d, "GET", "/interno/terminal/missoes/7", {}, quem);
  assert.deepEqual([m?.status, (m!.corpo as any).link], [200, "https://atlas.exemplo/loja/#missao-7"]);
  assert.equal((await terminalInterno(d, "GET", "/interno/terminal/missoes/8", {}, quem))?.status, 404);
  assert.deepEqual(trilha.map((t) => [t.conta, t.terminal, t.ferramenta, t.erro]), [["ana", "notebook", "missoes", false], ["ana", "notebook", "missao", false], ["ana", "notebook", "missao", true]]);
});

test("abrir pelo terminal: conferido, vira cartão no pacote, e a resposta diz onde aprovar", async () => {
  const { d, pedidos } = montar();
  const r = await terminalInterno(d, "POST", "/interno/terminal/pedidos", { tipo: "abrir", agente: "revisor", modo: "auto", pedido: "revise" }, quem);
  assert.equal(r?.status, 201);
  assert.deepEqual(r!.corpo, { pedido: 3, estado: "pendente", aprovar_em: "https://atlas.exemplo/loja/" });
  assert.deepEqual(pedidos[0], { tipo: "abrir", conta: "ana", terminal: "notebook", missao: null, resumo: "Abrir uma missão no pacote Loja (loja) para Revisor (@revisor)?",
    cartao: { tipo: "abrir", pacote: "loja", pacote_nome: "Loja", agente: "revisor", agente_nome: "Revisor", modo: "plano", modo_nome: "planeja, você aprova, depois executa (plan mode + aprovação)", pedido: "revise", terminal: "notebook", conta: "ana" } });
  assert.equal((await terminalInterno(d, "POST", "/interno/terminal/pedidos", { tipo: "abrir", agente: "revisor", modo: "livre", pedido: "x" }, quem))?.status, 400);
});

test("responder pelo terminal: cartão na própria missão; missão em livre ou inexistente é recusada", async () => {
  const { d, pedidos } = montar();
  const r = await terminalInterno(d, "POST", "/interno/terminal/pedidos", { tipo: "mensagem", missao: 7, pedido: "continue pelo módulo de frete" }, quem);
  assert.equal(r?.status, 201);
  assert.deepEqual([pedidos[0].missao, pedidos[0].cartao.tipo, pedidos[0].cartao.pedido], [7, "mensagem", "continue pelo módulo de frete"]);
  assert.match(pedidos[0].resumo, /missão 7/);
  const livre = montar({ missao: async () => ({ id: 7, titulo: "x", estado: "rodando", autonomia: "livre" } as any) });
  assert.match(((await terminalInterno(livre.d, "POST", "/interno/terminal/pedidos", { tipo: "mensagem", missao: 7, pedido: "x" }, quem))!.corpo as any).erro, /livre/);
  assert.equal((await terminalInterno(d, "POST", "/interno/terminal/pedidos", { tipo: "mensagem", missao: 99, pedido: "x" }, quem))?.status, 404);
  assert.equal((await terminalInterno(d, "POST", "/interno/terminal/pedidos", { tipo: "mensagem", missao: 7, pedido: "a\u202eb" }, quem))?.status, 400);
  assert.equal((await terminalInterno(d, "POST", "/interno/terminal/pedidos", { tipo: "aprovar", missao: 7 }, quem))?.status, 400);
});

test("o estado de um pedido só para quem pediu", async () => {
  const { d } = montar();
  assert.equal((await terminalInterno(d, "GET", "/interno/terminal/pedidos/3", {}, quem))?.status, 200);
  assert.equal((await terminalInterno(d, "GET", "/interno/terminal/pedidos/3", {}, { conta: "bia", terminal: "x" }))?.status, 404);
});

test("sem conta, nada; rota desconhecida não é daqui", async () => {
  const { d } = montar();
  assert.equal((await terminalInterno(d, "GET", "/interno/terminal/missoes", {}, { conta: "", terminal: "x" }))?.status, 403);
  assert.equal(await terminalInterno(d, "GET", "/interno/terminal/outra", {}, quem), null);
});

test("na trilha: a chamada do terminal e a missão aberta a pedido do terminal", () => {
  const i = itemDoTerminal({ id: 4, em: new Date("2026-12-21T10:00:00Z"), conta: "ana", terminal: "notebook", ferramenta: "missao", resumo: "missão 7", erro: false });
  assert.deepEqual([i.tipo, i.conta, i.agente, i.missao_id, i.detalhe, i.em], ["terminal", "ana", "notebook", null, "missao: missão 7", "2026-12-21T10:00:00.000Z"]);
  assert.match(textoEntrePacotes({ sentido: "recebido", origem: { tipo: "terminal", terminal: "notebook", conta: "ana" }, agente: "revisor", agente_nome: "Revisor", modo: "plano", modo_nome: "planeja", aprovacao: 9 }),
    /^aberta a pedido do terminal notebook \(conta ana\), para Revisor/);
});
