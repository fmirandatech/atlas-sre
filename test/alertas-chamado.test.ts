import { test } from "node:test";
import assert from "node:assert/strict";
import { lerMapaAlertas } from "../src/core/alertas/mapa.ts";
import { agruparAlertas } from "../src/core/alertas/agrupar.ts";
import { rascunhoChamado, camposDoChamado, abrirChamado, rascunho, contextoGrafana, ChamadoInvalido } from "../src/core/alertas/chamado.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { pastaComMapa } from "./fixtures/mapa-chamados.ts";
import { credencial, comApi, jiraFalso } from "./fixtures/jira-falso.ts";
import { pastaComAlertas } from "./fixtures/mapa-alertas.ts";

const M = lerMapaAlertas(pastaComAlertas())!;
const disco = (inst: string, v: number) => ({ labels: { __alert_rule_uid__: "disco-adm", alertname: "Filesystem acima de 80% [c-adm]", ambiente: "prd", cluster: "c-adm", instance: inst, severidade: "aviso" },
  annotations: { resumo: `/var em ${inst} passou de 80%`, __values__: JSON.stringify({ A: v }) }, startsAt: "2026-11-16T23:57:10.000Z", fingerprint: inst, status: { state: "active" } });
const [G] = agruparAlertas(M, [disco("SRV1", 82.2), disco("SRV2", 85)]);

test("rascunho: curto, sem travessão, com alvos, ambiente e link (porte do legado)", () => {
  const r = rascunhoChamado({ ...G, causa: "imagens antigas — sem prune" });
  assert.equal(r.resumo, "Alerta Grafana: Filesystem acima de 80% [c-adm]");
  const linhas = r.descricao.split("\n");
  assert.ok(linhas.length >= 3 && linhas.length <= 6);
  assert.doesNotMatch(r.descricao, /[—–]/);
  assert.match(r.descricao, /SRV1 e SRV2 \(2 ocorrências\)/);
  assert.match(r.descricao, /Ambiente: produção, severidade aviso/);
  assert.match(r.descricao, /alerting\/grafana\/disco-adm\/view/);
});

test("campos pelo modelo do pacote: prioridade pela severidade, descrição em ADF, rótulo com a chave, atribuído a mim", () => {
  const c: any = camposDoChamado(M, G, "resumo do teste", "linha um\nlinha dois", "eu-123").fields;
  assert.equal(c.project.key, "OPS");
  assert.equal(c.customfield_100, "OPS-1");
  assert.deepEqual(c.labels, ["OPS", "alertas", G.chave]);
  assert.deepEqual(c.assignee, { id: "eu-123" });
  assert.equal(c.priority.name, "Low");
  assert.equal(c.description.type, "doc");
  assert.equal(c.description.content.length, 2);
});

function bancoFalso(dados: any) {
  const linha: any = { chave: G.chave, dados, chamado_key: null, chamado_em: null };
  const q = async (sql: string, p: any[] = []) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.startsWith("SELECT dados, chamado_key, chamado_em FROM atlas.alertas_grafana")) return p[0] === linha.chave ? [{ ...linha }] : [];
    if (s.startsWith("UPDATE atlas.alertas_grafana SET chamado_em=now() WHERE chave=$1 AND chamado_key IS NULL")) {
      if (linha.chamado_key || linha.chamado_em) return []; linha.chamado_em = new Date(); return [{ chave: linha.chave }];
    }
    if (s.startsWith("UPDATE atlas.alertas_grafana SET chamado_key=$2")) { linha.chamado_key = p[1]; return []; }
    if (s.startsWith("UPDATE atlas.alertas_grafana SET chamado_em=NULL")) { if (!linha.chamado_key) linha.chamado_em = null; return []; }
    throw new Error("sql inesperado " + s);
  };
  return { q, linha };
}

async function montar(existente: string | null) {
  const j = await jiraFalso((r) => {
    if (r.url.startsWith("/rest/api/3/myself")) return { status: 200, corpo: { accountId: "id-ana" } };
    if (r.url.startsWith("/rest/api/3/search/jql")) return { status: 200, corpo: { issues: existente ? [{ key: existente }] : [] } };
    if (r.url === "/rest/api/3/issue" && r.metodo === "POST") return { status: 201, corpo: { key: "OPS-77" } };
    return { status: 404, corpo: {} };
  });
  const b = bancoFalso(G);
  const eventos: any[] = [];
  const d: any = { mapa: M, chamados: lerMapaChamados(pastaComMapa(comApi(j.base, credencial())))!, q: b.q, extras: { aoAbrirChamado: async (...a: any[]) => { eventos.push(a); } } };
  return { j, b, d, eventos };
}

test("dois cliques: um chamado só; o segundo é recusado pela reserva", async () => {
  const m = await montar(null);
  try {
    const [a, b] = await Promise.allSettled([abrirChamado(m.d, G.chave, "resumo do chamado", "descrição com mais de vinte caracteres"), abrirChamado(m.d, G.chave, "resumo do chamado", "descrição com mais de vinte caracteres")]);
    assert.equal([a, b].filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(m.j.pedidos.filter((x) => x.metodo === "POST").length, 1);
    assert.equal(m.b.linha.chamado_key, "OPS-77");
    assert.equal(m.eventos.length, 1);
    const jql = decodeURIComponent(m.j.pedidos.find((x) => x.url.startsWith("/rest/api/3/search/jql")).url);
    assert.match(jql, new RegExp(`labels = "${G.chave}"`));
  } finally { m.j.s.close(); }
});

test("chamado já aberto por fora: liga e devolve já existia sem POST", async () => {
  const m = await montar("OPS-5");
  try {
    const r: any = await abrirChamado(m.d, G.chave, "resumo do chamado", "descrição com mais de vinte caracteres");
    assert.equal(r.ja_existia, true);
    assert.equal(r.chave, "OPS-5");
    assert.equal(m.j.pedidos.filter((x) => x.metodo === "POST").length, 0);
    assert.equal(m.b.linha.chamado_key, "OPS-5");
    assert.equal((await rascunho(m.d, G.chave)).existente, "OPS-5");
  } finally { m.j.s.close(); }
});

test("chave hostil e tamanhos fora: recusa antes do Jira; contexto diz se já há chamado", async () => {
  const m = await montar(null);
  try {
    for (const k of ['alerta-x" OR project = X', "../x", "ALERTA"]) await assert.rejects(abrirChamado(m.d, k, "resumo do chamado", "descrição com mais de vinte caracteres"), ChamadoInvalido);
    await assert.rejects(abrirChamado(m.d, G.chave, "curto", "descrição com mais de vinte caracteres"), /resumo/);
    await assert.rejects(abrirChamado(m.d, G.chave, "resumo do chamado", "curta"), /descrição/);
    assert.equal(m.j.pedidos.length, 0);
    const c = await contextoGrafana(m.d, G.chave);
    assert.match(c.texto, /SRV1/);
    assert.match(c.texto, /Ainda não há chamado/);
  } finally { m.j.s.close(); }
});

test("rotas: sem mapa 404; rascunho traz o épico do mapa", async () => {
  const { rotasAlertas } = await import("../src/core/alertas/chamado.ts");
  assert.equal((await rotasAlertas(async () => null)["GET /grafana/alertas/:chave/rascunho"](new URL("http://x"), null, { chave: "a" })).status, 404);
  const m = await montar(null);
  try {
    const r: any = await rotasAlertas(async () => m.d)["GET /grafana/alertas/:chave/rascunho"](new URL("http://x"), null, { chave: G.chave });
    assert.equal(r.corpo.epico, "OPS-1");
  } finally { m.j.s.close(); }
});

test("mapa: url do Grafana só https (ou http local) e campos do chamado precisam gravar {chave}", async () => {
  const { pastaComAlertas } = await import("./fixtures/mapa-alertas.ts");
  assert.throws(() => lerMapaAlertas(pastaComAlertas("http://grafana.exemplo")), /https/);
  const { writeFileSync, readFileSync } = await import("node:fs"); const { join } = await import("node:path");
  const p = pastaComAlertas("https://grafana.exemplo"); const y = join(p, ".atlas", "pacote.yaml");
  writeFileSync(y, readFileSync(y, "utf8").replace('labels: [OPS, alertas, "{chave}"]', "labels: [OPS, alertas]"));
  assert.throws(() => lerMapaAlertas(p), /\{chave\}/);
});

test("contexto de alerta inexistente: texto amigável, sem lançar", async () => {
  const m = await montar(null);
  try { assert.match((await contextoGrafana(m.d, "alerta-que-nao-existe")).texto, /não está no Atlas/); } finally { m.j.s.close(); }
});
