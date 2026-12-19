import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textoComMencoes, postarComentario, ComentarioInvalido } from "../src/core/chamados/comentar.ts";
import { contextoChamado, pedidoFollowup } from "../src/core/chamados/contexto.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { IntegracoesDoNucleo } from "../src/core/integracoes-nucleo.ts";
import { pastaComMapa } from "./fixtures/mapa-chamados.ts";

const FALSO = join(import.meta.dirname, "fixtures", "mcp-chamados-falso.ts");
function montar(postados: any[] = []) {
  const pasta = pastaComMapa();
  const registro = join(mkdtempSync(join(tmpdir(), "reg-")), "comentar.jsonl");
  writeFileSync(join(pasta, ".mcp.json"), JSON.stringify({ mcpServers: { falso: { command: process.execPath, args: [FALSO, "--registro", registro] } } }));
  const integ = new IntegracoesDoNucleo(pasta);
  const gravados: any[] = [];
  const avisos: any[] = [];
  const q = async (sql: string, p: any[] = []) => {
    if (/^SELECT criado_em FROM atlas.comentarios_postados/.test(sql)) return postados.filter((x) => x.missao_id === p[0]);
    if (/^INSERT INTO atlas.comentarios_postados/.test(sql)) { gravados.push(p); return [{ id: 1, criado_em: "2026-12-17T10:00:00Z" }]; }
    if (/^UPDATE atlas.comentarios_postados/.test(sql)) return [{ id: 1, criado_em: "2026-12-17T10:00:00Z" }];
    if (/^DELETE FROM atlas.comentarios_postados/.test(sql)) return [];
    if (/FROM atlas.missoes/.test(sql)) return [{ id: 3, quando: "2026-12-10T10:00:00Z", resultado: "follow-up anterior" }];
    throw new Error("sql inesperado: " + sql);
  };
  const deps = { mapa: lerMapaChamados(pasta)!, chamar: integ.chamar.bind(integ), q, extras: { aoComentar: async (...a: any[]) => { avisos.push(a); }, nota: async () => "nota do pacote" } };
  return { pasta, integ, deps, gravados, avisos, postou: () => existsSync(registro) ? readFileSync(registro, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [] };
}

test("textoComMencoes troca @Nome resolvido pela sintaxe com id", () => {
  assert.equal(textoComMencoes("Oi @Rui Cliente, pode testar? @Ninguém", new Map([["Rui Cliente", "id-rui"]]), "[~accountid:{id}]"),
    "Oi [~accountid:id-rui], pode testar? @Ninguém");
});

test("travas: chave fora dos prefixos, tamanho, chamado de outro e segundo comentário da missão; nada é postado", async () => {
  const m = montar([{ missao_id: 9 }]);
  try {
    await assert.rejects(postarComentario(m.deps as any, "OUTRO-1", "texto com tamanho bom", null), ComentarioInvalido);
    await assert.rejects(postarComentario(m.deps as any, "PROJ-1", "curto", null), /10 a 3000/);
    await assert.rejects(postarComentario(m.deps as any, "PROJ-3", "texto com tamanho bom", null), /não está em seu nome/);
    await assert.rejects(postarComentario(m.deps as any, "PROJ-1", "texto com tamanho bom", 9), /já foi postado/);
    assert.deepEqual(m.postou(), []);
  } finally { await m.integ.fechar(); }
});

test("caso feliz: menção única vira id, ambígua fica em texto e na lista; grava e avisa o pacote", async () => {
  const m = montar();
  try {
    const r = await postarComentario(m.deps as any, "PROJ-1", "Oi @Rui Cliente e @Bia Outra, segue o teste.", 5);
    assert.deepEqual(m.postou(), [{ chave: "PROJ-1", corpo: "Oi [~accountid:id-rui] e @Bia Outra, segue o teste." }]);
    assert.deepEqual(r.mencionados, ["Rui Cliente"]);
    assert.deepEqual(r.nao_resolvidos, ["Bia Outra"]);
    assert.equal(r.comentario_id, "c-99");
    assert.equal(r.url, "https://chamados.exemplo/browse/PROJ-1?focusedCommentId=c-99");
    assert.equal(m.gravados.length, 1);
    assert.equal(m.avisos[0][0], "PROJ-1");
  } finally { await m.integ.fechar(); }
});

test("contexto do follow-up: chamado, bola, nota do pacote e follow-ups anteriores; pedido do arquivo", async () => {
  const m = montar();
  try {
    const c = await contextoChamado(m.deps as any, "PROJ-1");
    assert.equal(c.titulo, "PROJ-1: Chamado 1");
    for (const s of ["Descrição do chamado 1", "Rui Cliente", "nota do pacote", "follow-up anterior", "Com quem está a bola"]) assert.ok(c.texto.includes(s), s);
    assert.equal(pedidoFollowup(m.deps.mapa, m.pasta, "PROJ-1", "Chamado 1", "Ana"), "Follow-up do PROJ-1 (Chamado 1) de Ana.");
    assert.match((await contextoChamado(m.deps as any, "x;y")).texto, /inválido/);
  } finally { await m.integ.fechar(); }
});

// ---- Revisão final do 3A ----
test("menção a nome inexistente nunca vira menção a outra pessoa; @Rui não pega @Ruivo", async () => {
  const m = montar();
  try {
    const r = await postarComentario(m.deps as any, "PROJ-1", "@Rui Inexistente pode ver isso? e @Ruivo também", 11);
    assert.deepEqual(r.mencionados, []);
    assert.ok(r.nao_resolvidos.includes("Rui Inexistente"));
    assert.equal(m.postou()[0].corpo, "@Rui Inexistente pode ver isso? e @Ruivo também");
  } finally { await m.integ.fechar(); }
  assert.equal(textoComMencoes("@Rui e @Ruivo", new Map([["Rui", "id-rui"]]), "[~accountid:{id}]"), "[~accountid:id-rui] e @Ruivo");
});

test("dois cliques simultâneos na mesma missão: um só comentário", async () => {
  const m = montar();
  // q com reserva atômica simulada: o primeiro INSERT ... ON CONFLICT reserva, o segundo não.
  const reservas = new Set<number>();
  const q0 = m.deps.q;
  (m.deps as any).q = async (sql: string, p: any[] = []) => {
    if (/ON CONFLICT/.test(sql)) { if (reservas.has(p[1])) return []; reservas.add(p[1]); return [{ id: 1, criado_em: "x" }]; }
    if (/^UPDATE atlas.comentarios_postados/.test(sql) || /^DELETE FROM atlas.comentarios_postados/.test(sql)) return [];
    return q0(sql, p);
  };
  try {
    const rs = await Promise.allSettled([1, 2].map(() => postarComentario(m.deps as any, "PROJ-1", "comentário duplicado talvez", 12)));
    assert.equal(rs.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(m.postou().length, 1);
  } finally { await m.integ.fechar(); }
});

test("pedido de follow-up fora da pasta do pacote é recusado", async () => {
  const { pastaComMapa } = await import("./fixtures/mapa-chamados.ts");
  const { MAPA_YAML } = await import("./fixtures/mapa-chamados.ts");
  const p = pastaComMapa(MAPA_YAML.replace("pedido: .atlas/chamados/followup.md", "pedido: ../../etc/passwd"));
  assert.throws(() => lerMapaChamados(p), /pedido/);
});
