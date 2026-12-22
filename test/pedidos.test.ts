/** O pedido de missão entre pacotes: o que a pessoa aprova no cartão é exatamente o que abre. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { conferirPedido, chaveDoPedido, aprovacaoEntregavel, MODOS_DE_PEDIDO, PEDIDO_MAX } from "../src/core/pedidos.ts";

const ags = [{ id: "revisor", nome: "Revisor" }, { id: "saude", nome: "Saúde", autonomiaMax: "leitura" }];
const conf = (b: any) => conferirPedido({ agente: "revisor", pedido: "faça o relatório", ...b }, ags);
const erro = (b: any) => { const r = conf(b); assert.equal(r.ok, false); return (r as any).erro as string; };

test("sem modo vale perguntar antes; o teto do agente rebaixa, e o modo conferido já é o que vale", () => {
  const r = conf({});
  assert.deepEqual(r, { ok: true, agente: "revisor", agente_nome: "Revisor", modo: "propoe", modo_nome: "pergunta antes de mudar (padrão do Claude Code)", pedido: "faça o relatório" });
  assert.equal((conf({ agente: "saude", modo: "auto" }) as any).modo, "leitura");
});

test("livre, o modo legado e modo desconhecido são recusados", () => {
  assert.ok(!MODOS_DE_PEDIDO.includes("livre"));
  for (const modo of ["livre", "auto-nao-prod", "executa-nao-prod", "x", "toString"]) assert.match(erro({ modo }), /modo/);
  assert.match(erro({ modo: "livre" }), /livre.*só a pessoa/s);
});

test("o texto nunca é cortado: passou do limite, é recusado; vazio também", () => {
  assert.equal((conf({ pedido: "a".repeat(PEDIDO_MAX) }) as any).pedido.length, 8000);
  assert.match(erro({ pedido: "a".repeat(PEDIDO_MAX + 1) }), /8000/);
  assert.match(erro({ pedido: "  \n " }), /pedido/);
  assert.match(erro({ pedido: undefined }), /pedido/);
});

test("caractere invisível que faria o cartão mostrar outra coisa é recusado; quebra de linha, tabulação e emoji passam", () => {
  for (const c of ["\u0000", "\u001b", "\u202e", "\u2066", "\u200b", "\u{e0041}", "\u{e0100}", "\u00ad", "\u034f", "\u115f", "\u180e", "\u2800", "\u3164", "\ufff9", "\ud800", "\u200d", "\ufe0f", "\u2028"]) assert.match(erro({ pedido: `oi${c}tudo` }), /invis/);
  for (const c of ["\n", "\t", "\r\n", "🚀", "👩‍💻", "❤️", "1️⃣", "👩🏽‍⚕️", "ção", "日本", "\u00a0"]) assert.equal(conf({ pedido: `oi${c}tudo` }).ok, true, JSON.stringify(c));
});

test("agente que não existe: diz quais existem", () => {
  assert.match(erro({ agente: "nada" }), /@revisor.*@saude/s);
});

test("a chave junta o pacote de origem e a aprovação", () => assert.equal(chaveDoPedido("atlas", 12), "atlas:12"));

test("só entrega aprovação de missão, aprovada por uma conta, há menos de 30 minutos", () => {
  const agora = new Date("2026-01-10T12:00:00Z");
  const pedido = { pacote: "loja", agente: "revisor", modo: "propoe", pedido: "x" };
  const a = { categoria: "missao-em-pacote", estado: "aprovada", conta: "ana", decidida_em: new Date("2026-01-10T11:40:00Z"), pedido };
  assert.deepEqual(aprovacaoEntregavel(a, agora), { ok: true, conta: "ana", pedido });
  for (const [m, re] of [[{ estado: "pendente" }, /aprovad/], [{ estado: "negada" }, /aprovad/], [{ categoria: "configuracao" }, /missão/], [{ conta: null }, /conta/], [{ pedido: null }, /missão/], [{ decidida_em: new Date("2026-01-10T11:29:00Z") }, /30 minutos/], [{ decidida_em: null }, /30 minutos/]] as const) {
    const r = aprovacaoEntregavel({ ...a, ...m } as any, agora);
    assert.equal(r.ok, false, JSON.stringify(m)); assert.match((r as any).erro, re);
  }
  assert.equal(aprovacaoEntregavel(undefined, agora).ok, false);
  assert.equal(aprovacaoEntregavel({ ...a, ferramenta: "terminal" }, agora).ok, false);   // o do terminal não sai do pacote
  assert.equal(aprovacaoEntregavel({ ...a, ferramenta: "atlas_abrir_missao" }, agora).ok, true);
});

test("na entrega, o modo já limitado pelo teto vale mesmo sendo um que não se pede (auto-nao-prod); livre nunca", async () => {
  const { conferirPedido } = await import("../src/core/pedidos.ts");
  const ags = [{ id: "plantao", nome: "Plantão", autonomiaMax: "auto-nao-prod" }];
  const pedido = conferirPedido({ agente: "plantao", modo: "auto", pedido: "x" }, ags);
  assert.equal((pedido as any).modo, "auto-nao-prod");
  assert.equal(conferirPedido({ agente: "plantao", modo: "auto-nao-prod", pedido: "x" }, ags).ok, false);   // pedido direto, não
  assert.equal((conferirPedido({ agente: "plantao", modo: "auto-nao-prod", pedido: "x" }, ags, { jaLimitado: true }) as any).modo, "auto-nao-prod");
  assert.equal(conferirPedido({ agente: "plantao", modo: "livre", pedido: "x" }, ags, { jaLimitado: true }).ok, false);
});

test("a chave do pedido usa o identificador do cartão (não repete se o pacote for reinstalado); cartão antigo cai no número", async () => {
  const { chaveDoPedido } = await import("../src/core/pedidos.ts");
  assert.equal(chaveDoPedido("atlas", "0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f"), "atlas:0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f");
  assert.equal(chaveDoPedido("atlas", 12), "atlas:12");
});

test("aprovar com um motivo escrito não vale para o cartão de missão em pacote: nem pela tela, nem pela rota", async () => {
  const { decisaoRecusada } = await import("../src/core/pedidos.ts");
  assert.match(decisaoRecusada("missao-em-pacote", "aprovar", "só em homologação") ?? "", /negue/);
  assert.match(decisaoRecusada("missao-em-pacote", "sempre", "x") ?? "", /negue/);
  assert.equal(decisaoRecusada("missao-em-pacote", "negar", "agora não"), null);
  assert.equal(decisaoRecusada("missao-em-pacote", "aprovar", "   "), null);
  assert.equal(decisaoRecusada("harness", "aprovar", "ok"), null);
});

test("Mensageiro cards: approving with a note is refused too (it would not reach anyone); denying with a reason is fine", async () => {
  const { decisaoRecusada } = await import("../src/core/pedidos.ts");
  for (const c of ["mensageiro-ida", "mensageiro-pedido", "mensageiro-resposta"]) {
    assert.match(decisaoRecusada(c, "aprovar", "só se der") ?? "", /negue/, c);
    assert.equal(decisaoRecusada(c, "negar", "fora do escopo"), null, c);
  }
  assert.equal(decisaoRecusada("mensageiro-continuar", "aprovar", "ok"), null);
});
