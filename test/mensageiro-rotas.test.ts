/** Mensageiro routes: the core's internal ones and the entrada's, with fake cores. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mensageiroInterno, type DepsRotasMensageiro } from "../src/core/mensageiro-rotas.ts";
import { enviarMensageiro, avisarMensageiro, type DepsEntradaMensageiro } from "../src/entrada/mensageiro.ts";

const CH = "0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f";
function core(extra: Partial<DepsRotasMensageiro> = {}) {
  const feito: any[] = [];
  const d: DepsRotasMensageiro = {
    lerIda: async (c) => c === CH ? { chave: CH, pai: null, texto: "crie o banco", motivo: "lançamento", conta: "ana", missao: 7, destino: "infra" } : null,
    receberPedido: async (p) => { feito.push(["receber", p]); return { novo: true }; },
    lerRecebido: async (c) => c === CH ? { chave: CH, origem: "loja", estado: "respondido", motivo: null, resposta: "ok" } : null,
    receberRetorno: async (r) => { feito.push(["retorno", r]); return true; },
    ...extra,
  };
  return { d, feito };
}

test("core: the origin shows only an approved request; the destination accepts a well-formed one", async () => {
  const { d, feito } = core();
  assert.equal((await mensageiroInterno(d, "GET", `/interno/mensageiro/ida/${CH}`, {}))?.status, 200);
  assert.equal((await mensageiroInterno(d, "GET", "/interno/mensageiro/ida/nao-e-uuid", {}))?.status, 404);
  const ok = { chave: CH, pai: null, origem: { pacote: "loja", pacote_nome: "Loja", missao: 7 }, aprovou: "ana", texto: "crie o banco", motivo: null };
  assert.equal((await mensageiroInterno(d, "POST", "/interno/mensageiro/receber", ok))?.status, 201);
  assert.equal((await mensageiroInterno(d, "POST", "/interno/mensageiro/receber", { ...ok, texto: "a\u202eb" }))?.status, 400);
  assert.equal((await mensageiroInterno(d, "POST", "/interno/mensageiro/receber", { ...ok, chave: "x" }))?.status, 400);
  assert.equal(feito.length, 1);
});

test("core: the destination tells only what has been decided; the origin takes back a known state", async () => {
  const pendente = core({ lerRecebido: async () => ({ chave: CH, origem: "loja", estado: null, motivo: null, resposta: null }) });
  assert.equal((await mensageiroInterno(pendente.d, "GET", `/interno/mensageiro/recebido/${CH}`, {}))?.status, 409);
  const { d, feito } = core();
  assert.equal((await mensageiroInterno(d, "POST", "/interno/mensageiro/retorno", { chave: CH, estado: "respondido", resposta: "ok", motivo: null, aprovou: "bia", pacote: "infra", pacote_nome: "Infra" }))?.status, 200);
  assert.equal((await mensageiroInterno(d, "POST", "/interno/mensageiro/retorno", { chave: CH, estado: "aprovado", pacote: "infra" }))?.status, 400);
  assert.equal(feito.length, 1);
  assert.equal(await mensageiroInterno(d, "GET", "/interno/outra", {}), null);
});

const regs = [
  { id: "loja", nome: "Loja", pasta: "/p", banco: "a", porta_core: 1, porta_web: 2, atras_da_entrada: true, mensageiro: { manda_para: ["infra"], recebe_de: [] } },
  { id: "infra", nome: "Infra", pasta: "/p", banco: "b", porta_core: 3, porta_web: 4, atras_da_entrada: true, mensageiro: { manda_para: [], recebe_de: ["loja"] } },
  { id: "outro", nome: "Outro", pasta: "/p", banco: "c", porta_core: 5, porta_web: 6, atras_da_entrada: true },
];
function entrada(respostas: Record<string, { status: number; corpo: any }> = {}, r: any[] = regs) {
  const chamadas: any[] = [];
  const d: DepsEntradaMensageiro = { registro: () => r as any, core: async (p, m, c, corpo) => { chamadas.push([p.id, m, c, corpo]); return respostas[`${p.id} ${m} ${c.split("/").slice(0, 4).join("/")}`] ?? { status: 200, corpo: m === "GET" && c.includes("/ida/") ? { chave: CH, pai: null, texto: "crie o banco", motivo: "x", conta: "ana", missao: 7, destino: "infra" } : m === "GET" ? { chave: CH, origem: "loja", estado: "respondido", motivo: null, resposta: "ok" } : { ok: true } }; } };
  return { d, chamadas };
}

test("entrada: sends what the origin card holds to the destination, with no account check against it (decision 3)", async () => {
  const { d, chamadas } = entrada();
  assert.equal((await enviarMensageiro(d, "loja", CH)).status, 201);
  assert.deepEqual(chamadas[1], ["infra", "POST", "/interno/mensageiro/receber", { chave: CH, pai: null, origem: { pacote: "loja", pacote_nome: "Loja", missao: 7 }, aprovou: "ana", texto: "crie o banco", motivo: "x" }]);
});

test("entrada: a path not opened on both sides is refused, and nothing reaches the destination", async () => {
  const fechado = entrada({}, [regs[0], { ...regs[1], mensageiro: { manda_para: [], recebe_de: [] } }, regs[2]]);
  const r = await enviarMensageiro(fechado.d, "loja", CH);
  assert.equal(r.status, 403); assert.match((r.corpo as any).erro, /não recebe/);
  assert.equal(fechado.chamadas.length, 1);
  const semIda = entrada({ "loja GET /interno/mensageiro/ida": { status: 404, corpo: { erro: "não" } } });
  assert.equal((await enviarMensageiro(semIda.d, "loja", CH)).status, 404);
  const caiu = entrada({ "infra POST /interno/mensageiro/receber": { status: 0, corpo: null } });
  assert.equal(((await enviarMensageiro(caiu.d, "loja", CH)).corpo as any).tentar, true);
});

test("entrada: takes back to the origin what the destination decided, read in the destination core", async () => {
  const { d, chamadas } = entrada();
  assert.equal((await avisarMensageiro(d, "infra", CH)).status, 200);
  assert.deepEqual(chamadas[1], ["loja", "POST", "/interno/mensageiro/retorno", { chave: CH, estado: "respondido", motivo: null, resposta: "ok", pacote: "infra", pacote_nome: "Infra" }]);   // never who decided
  const pendente = entrada({ "infra GET /interno/mensageiro/recebido": { status: 409, corpo: { erro: "ainda não decidido" } } });
  assert.equal((await avisarMensageiro(pendente.d, "infra", CH)).status, 409);
  assert.equal(pendente.chamadas.length, 1);
});

test("core: the destination checks the reason and the request again, for invisibles and secrets", async () => {
  const { d, feito } = core();
  const ok = { chave: CH, pai: null, origem: { pacote: "loja", pacote_nome: "Loja", missao: 7 }, aprovou: "ana", texto: "crie o banco", motivo: null };
  assert.equal((await mensageiroInterno(d, "POST", "/interno/mensageiro/receber", { ...ok, motivo: "x\u202ey" }))?.status, 400);
  assert.equal((await mensageiroInterno(d, "POST", "/interno/mensageiro/receber", { ...ok, texto: "senha=Xk9mP2qLz7" }))?.status, 400);
  assert.equal(feito.length, 0);
});

test("entrada: a destination failure goes back as a fixed sentence, never the internal error", async () => {
  const { d } = entrada({ "infra POST /interno/mensageiro/receber": { status: 500, corpo: { erro: "duplicate key value violates unique constraint" } } });
  const r = await enviarMensageiro(d, "loja", CH);
  assert.doesNotMatch(JSON.stringify(r.corpo), /duplicate|constraint/);
});
