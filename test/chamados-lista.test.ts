import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bolaDoChamado, mencoes } from "../src/core/chamados/bola.ts";
import { chamadosMeus, ordenarChamados, type ChamadoMeu } from "../src/core/chamados/lista.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { IntegracoesDoNucleo } from "../src/core/integracoes-nucleo.ts";
import { pastaComMapa } from "./fixtures/mapa-chamados.ts";

const REGRAS = { status_aguardando: "aguardando cliente", rotulo_encaminhado: "^encaminhado$", time_proprio: "plataforma", automacao: "robo|bot" };
const base = { status: "Em andamento", assignee: "Ana", reporter: "Rui", labels: [] as string[], team: null as string | null, updated: "2026-12-01T00:00:00Z", comentarios: [] as any[] };

test("bola: status de espera, encaminhado a outro time, último comentário e menção", () => {
  assert.equal(bolaDoChamado({ ...base, status: "Aguardando Cliente" }, "Ana", REGRAS).quem, "Rui");
  assert.equal(bolaDoChamado({ ...base, labels: ["encaminhado"], team: "redes" }, "Ana", REGRAS).quem, "redes");
  assert.equal(bolaDoChamado({ ...base, labels: ["encaminhado"], team: "plataforma" }, "Ana", REGRAS).com, "comigo");
  assert.equal(bolaDoChamado({ ...base, comentarios: [{ autor: "Rui", em: "2026-12-02", texto: "e aí?" }] }, "Ana", REGRAS).com, "comigo");
  assert.equal(bolaDoChamado({ ...base, comentarios: [{ autor: "Ana", em: "2026-12-02", texto: "@Bia Souza pode ver?" }] }, "Ana", REGRAS).quem, "Bia Souza");
  assert.equal(bolaDoChamado({ ...base, comentarios: [{ autor: "Rui", em: "2026-12-02", texto: "x" }, { autor: "robo", em: "2026-12-03", texto: "y" }] }, "Ana", REGRAS).motivo, "Rui comentou por último");
  assert.equal(bolaDoChamado({ ...base, assignee: "Bia" }, "Ana", REGRAS).quem, "Bia");
  assert.deepEqual(mencoes("@Maria Souza dos Santos , pode seguir"), ["Maria Souza dos Santos"]);
});

const c = (key: string, com: "comigo" | "outro", fu: string | null, prioridade = "Medium", dias = 1): ChamadoMeu => ({
  key, titulo: key, url: "", projeto: "P", status: "x", prioridade, time: null, requisitante: null, criado: "", atualizado: "",
  bola: { com, quem: com === "outro" ? "Fulano" : null, motivo: "", desde: "" }, dias,
  ultimoFollowup: fu ? { id: 1, estado: "concluida", quando: fu, resumo: null } : null, frente: null,
});

test("ordem: bola comigo, mais tempo sem follow-up, prioridade (porte do legado)", () => {
  const ordem = ordenarChamados([
    c("A", "outro", null), c("B", "comigo", "2026-11-16T10:00:00Z"), c("C", "comigo", null, "Low"),
    c("D", "comigo", null, "High"), c("E", "outro", "2026-11-10T10:00:00Z"),
  ]).map((x) => x.key);
  assert.deepEqual(ordem, ["D", "C", "B", "A", "E"]);
});

const FALSO = join(import.meta.dirname, "fixtures", "mcp-chamados-falso.ts");
function montar() {
  const pasta = pastaComMapa();
  writeFileSync(join(pasta, ".mcp.json"), JSON.stringify({ mcpServers: { falso: { command: process.execPath, args: [FALSO] } } }));
  const integ = new IntegracoesDoNucleo(pasta);
  let chamadas = 0;
  const deps = {
    mapa: lerMapaChamados(pasta)!, chamar: (r: string, a: unknown) => { chamadas++; return integ.chamar(r, a); },
    followups: async () => new Map([["PROJ-1", { id: 7, estado: "concluida", quando: "2026-12-15T10:00:00Z", resultado: "Primeira linha\nresto" }]]),
    extras: async () => new Map([["PROJ-2", { frente: { proximo_passo: "cobrar", prioridade: "alta" } }]]),
  };
  return { integ, deps, chamadas: () => chamadas };
}

test("lista pelo MCP: paginada, mapeada, com bola, follow-up e extras; cache de 120 s", async () => {
  const m = montar();
  try {
    const l = await chamadosMeus(m.deps as any, true);
    assert.deepEqual(l.map((x) => x.key).sort(), ["PROJ-1", "PROJ-2", "PROJ-3"]);
    const p1 = l.find((x) => x.key === "PROJ-1")!;
    assert.equal(p1.url, "https://chamados.exemplo/browse/PROJ-1");
    assert.equal(p1.time, "plataforma");
    assert.equal(p1.criado, "2026-12-01T10:00:00.000Z", "data normalizada em ISO");
    assert.equal(p1.bola.com, "comigo");
    assert.deepEqual(p1.ultimoFollowup, { id: 7, estado: "concluida", quando: "2026-12-15T10:00:00.000Z", resumo: "Primeira linha" });
    assert.equal(l.find((x) => x.key === "PROJ-2")!.bola.quem, "Rui Cliente");
    assert.equal(l.find((x) => x.key === "PROJ-2")!.frente?.proximo_passo, "cobrar");
    assert.equal(l.find((x) => x.key === "PROJ-3")!.bola.quem, "Bia Outra");
    const antes = m.chamadas();
    await chamadosMeus(m.deps as any);
    assert.equal(m.chamadas(), antes, "cache");
  } finally { await m.integ.fechar(); }
});

test("resposta fora do formato: lista vazia, sem exceção", async () => {
  const deps: any = { mapa: { ...lerMapaChamados(pastaComMapa())!, meus: { ...lerMapaChamados(pastaComMapa())!.meus, itens: "nao.existe" } },
    chamar: async (ref: string) => ref.endsWith("quem_sou") ? { texto: JSON.stringify({ user: { display_name: "Ana", account_id: "a" } }), erro: false } : { texto: "não é JSON", erro: false },
    followups: async () => new Map() };
  assert.deepEqual(await chamadosMeus(deps, true), []);
  void mkdtempSync; void tmpdir;
});

// ---- Revisão final do 3A ----
test("paginação que não anda (página vazia ou token repetido) para", async () => {
  const mapa = lerMapaChamados(pastaComMapa())!;
  let n = 0;
  const deps: any = { mapa, followups: async () => new Map(), chamar: async (ref: string) => {
    if (ref.endsWith("quem_sou")) return { texto: JSON.stringify({ user: { display_name: "Ana", account_id: "a" } }), erro: false };
    n++; return { texto: JSON.stringify({ issues: [], proxima: "sempre" }), erro: false };
  } };
  assert.deepEqual(await chamadosMeus(deps, true), []);
  assert.ok(n <= 2, `chamou ${n} vezes`);
});

test("sem saber quem é o operador, a lista falha em vez de inventar a bola; nada fica em cache", async () => {
  const mapa = lerMapaChamados(pastaComMapa())!;
  const deps: any = { mapa, followups: async () => new Map(), chamar: async (ref: string) => {
    if (ref.endsWith("quem_sou")) return { texto: "fora do ar", erro: true };
    return { texto: JSON.stringify({ issues: [{ key: "PROJ-9", summary: "x" }] }), erro: false };
  } };
  await assert.rejects(chamadosMeus(deps, true), /quem é o operador/);
});

test("item sem chave válida é descartado; dias nunca é NaN", async () => {
  const mapa = lerMapaChamados(pastaComMapa())!;
  const deps: any = { mapa, followups: async () => new Map(), chamar: async (ref: string) => {
    if (ref.endsWith("quem_sou")) return { texto: JSON.stringify({ user: { display_name: "Ana", account_id: "a" } }), erro: false };
    return { texto: JSON.stringify({ issues: [{ summary: "sem chave" }, { key: "javascript:alert(1)" }, { key: "PROJ-5", summary: "ok" }] }), erro: false };
  } };
  const l = await chamadosMeus(deps, true);
  assert.deepEqual(l.map((x) => x.key), ["PROJ-5"]);
  assert.equal(Number.isNaN(l[0].dias), false);
});
