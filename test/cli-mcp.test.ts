/** As ferramentas que a LLM do terminal recebe, com a entrada de mentira. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ferramentasDoTerminal, type Cliente } from "../src/cli/ferramentas.ts";

function montar(o: { sessao?: string; pasta?: string | null; estados?: string[]; status?: number; semProgresso?: boolean } = {}) {
  const chamadas: any[] = [], estados = [...(o.estados ?? ["pendente", "aberta"])], progresso: string[] = [];
  const cliente: Cliente = async (metodo, rota, corpo) => {
    chamadas.push([metodo, rota, corpo]);
    if (rota === "/entrada/terminal/pacotes") return { status: 200, corpo: { pacotes: [{ id: "loja", nome: "Loja" }, { id: "atlas", nome: "Atlas" }] } };
    if (rota.endsWith("/pedidos") && metodo === "POST") return { status: o.status ?? 201, corpo: o.status ? { erro: "o pacote não tem esse agente" } : { pedido: 3, estado: "pendente", aprovar_em: "https://atlas.exemplo/loja/" } };
    if (rota.includes("/pedidos/3")) { const e = estados.length > 1 ? estados.shift()! : estados[0]; return { status: 200, corpo: { id: 3, estado: e, missao_id: e === "aberta" ? 9 : null, motivo: e === "negada" ? null : null, ...(e === "aberta" ? { link: "https://atlas.exemplo/loja/#missao-9" } : {}) } }; }
    if (rota.includes("/missoes/9")) return { status: 200, corpo: { id: 9, estado: "concluida", resultado: "pronto", link: "l" } };
    return { status: 200, corpo: { ok: rota } };
  };
  const f = ferramentasDoTerminal(cliente, { sessaoPacote: o.sessao ?? null, pastaAtual: o.pasta ?? null, esperar: async () => {}, progresso: o.semProgresso ? null : (m) => progresso.push(m), prazoMs: 60, intervaloMs: 1, agora: (() => { let t = 0; return () => (t += 1); })() });
  return { f, chamadas, progresso };
}

test("as ferramentas", () => {
  assert.deepEqual(Object.keys(montar().f).sort(), ["atlas_abrir_missao", "atlas_agentes", "atlas_ler_missao", "atlas_missoes", "atlas_pacotes", "atlas_pedido", "atlas_responder_missao"]);
});

test("pacotes: marca o da pasta atual", async () => {
  const r = await montar({ pasta: "loja" }).f.atlas_pacotes({});
  assert.match(r, /- loja \(Loja\): é o pacote desta pasta/);
  assert.match(r, /- atlas \(Atlas\)$/m);
});

test("abrir: manda o pedido, espera o cartão com progresso e devolve o número e o link", async () => {
  const { f, chamadas, progresso } = montar();
  const r = await f.atlas_abrir_missao({ pacote: "loja", agente: "revisor", pedido: "revise", modo: "plano" });
  assert.deepEqual(chamadas[0], ["POST", "/entrada/terminal/pacotes/loja/pedidos", { tipo: "abrir", agente: "revisor", pedido: "revise", modo: "plano" }]);
  assert.match(r, /Missão 9 aberta em loja: https:\/\/atlas\.exemplo\/loja\/#missao-9/);
  assert.ok(progresso.length >= 1);
  assert.match(progresso[0], /cartão.*https:\/\/atlas\.exemplo\/loja\//);
});

test("abrir: negado, falhou ou sem resposta no prazo, cada um diz o que houve", async () => {
  assert.match(await montar({ estados: ["negada"] }).f.atlas_abrir_missao({ pacote: "loja", agente: "r", pedido: "x" }), /negou/);
  assert.match(await montar({ estados: ["pendente"] }).f.atlas_abrir_missao({ pacote: "loja", agente: "r", pedido: "x" }), /pedido 3.*atlas_pedido/s);
  assert.match(await montar({ status: 400 }).f.atlas_abrir_missao({ pacote: "loja", agente: "r", pedido: "x" }), /não tem esse agente/);
});

test("responder: mensagem a uma missão, com cartão", async () => {
  const { f, chamadas } = montar({ estados: ["pendente", "entregue"] });
  assert.match(await f.atlas_responder_missao({ pacote: "loja", missao: 9, mensagem: "continue" }), /entregue/);
  assert.deepEqual(chamadas[0], ["POST", "/entrada/terminal/pacotes/loja/pedidos", { tipo: "mensagem", missao: 9, pedido: "continue" }]);
});

test("sessão assumida de uma missão: lê só o próprio pacote; em outro, abre e recebe só número e link", async () => {
  const { f, chamadas } = montar({ sessao: "atlas" });
  for (const [n, a] of [["atlas_missoes", { pacote: "loja" }], ["atlas_ler_missao", { pacote: "loja", missao: 9 }], ["atlas_agentes", { pacote: "loja" }], ["atlas_responder_missao", { pacote: "loja", missao: 9, mensagem: "x" }]] as const)
    assert.match(await (f as any)[n](a), /só lê o próprio pacote/, n);
  assert.equal(chamadas.length, 0);
  assert.match(await f.atlas_missoes({ pacote: "atlas" }), /ok/);
  const r = await f.atlas_abrir_missao({ pacote: "loja", agente: "r", pedido: "x" });
  assert.match(r, /Missão 9 aberta em loja: https:\/\/atlas\.exemplo\/loja\/#missao-9\. /);
  assert.doesNotMatch(r, /pronto/);
});

test("cliente sem progresso (desiste em 60 s): devolve o número do pedido na hora, sem esperar", async () => {
  const { f, chamadas } = montar({ semProgresso: true });
  const r = await f.atlas_abrir_missao({ pacote: "loja", agente: "r", pedido: "x" });
  assert.match(r, /pedido 3/); assert.match(r, /atlas_pedido/);
  assert.equal(chamadas.length, 1);
});

test("sessão assumida: o pedido em outro pacote mostra só o estado e o link, e o erro de lá não vem inteiro", async () => {
  const { f } = montar({ sessao: "atlas", estados: ["falhou"] });
  const r = await f.atlas_pedido({ pacote: "loja", pedido: 3 });
  assert.doesNotMatch(r, /motivo|não deu:/i);
  const e = await montar({ sessao: "atlas", status: 400 }).f.atlas_abrir_missao({ pacote: "loja", agente: "r", pedido: "x" });
  assert.doesNotMatch(e, /agente/);
  assert.match(e, /loja/);
});
