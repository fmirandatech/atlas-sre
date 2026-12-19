import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { lerMapaAlertas } from "../src/core/alertas/mapa.ts";
import { lerAlertas, gravarAlertas, cicloDeAlertas } from "../src/core/alertas/ler.ts";
import { pastaComAlertas } from "./fixtures/mapa-alertas.ts";

async function grafanaFalso(resp: (u: string) => { status: number; corpo?: unknown; local?: string }) {
  const pedidos: any[] = [];
  const s = createServer((req, res) => {
    pedidos.push({ u: req.url, auth: req.headers.authorization });
    const r = resp(req.url!);
    res.writeHead(r.status, { "content-type": "application/json", ...(r.local ? { location: r.local } : {}) }).end(JSON.stringify(r.corpo ?? {}));
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return { s, pedidos, url: `http://127.0.0.1:${(s.address() as any).port}` };
}
const batimento = { labels: { __alert_rule_uid__: "vigilia-batimento", alertname: "Batimento [hub]", cluster: "hub", severidade: "aviso" }, annotations: {}, startsAt: "2026-12-01T00:00:00Z", fingerprint: "b", status: { state: "active" } };
const alerta = (inst: string) => ({ labels: { alertname: "Disco", cluster: "c1", instance: inst, severidade: "aviso", ambiente: "prd" }, annotations: {}, startsAt: "2026-12-01T00:00:00Z", fingerprint: inst, status: { state: "active" } });

test("lê o Alertmanager com o token do pacote e agrupa", async () => {
  const g = await grafanaFalso(() => ({ status: 200, corpo: [batimento, alerta("a"), alerta("b")] }));
  try {
    const grupos = await lerAlertas(lerMapaAlertas(pastaComAlertas(g.url))!);
    assert.equal(grupos.length, 1);
    assert.equal(grupos[0].ocorrencias.length, 2);
    assert.match(g.pedidos[0].u, /^\/api\/alertmanager\/grafana\/api\/v2\/alerts\?active=true&silenced=true&inhibited=false/);
    assert.equal(g.pedidos[0].auth, "Bearer tok-gf-1");
  } finally { g.s.close(); }
});

test("gravar: upsert do que dispara e resolvido para o que sumiu", async () => {
  const sqls: any[] = [];
  const q = async (sql: string, p: any[] = []) => { sqls.push({ sql: sql.replace(/\s+/g, " ").trim(), p }); return /^UPDATE/.test(sql.trim()) ? [{ chave: "velho" }] : []; };
  const r = await gravarAlertas(q, [{ chave: "alerta-x", severidade: "aviso", ambiente: "prod", cluster: "c1", desde: "2026-12-01T00:00:00Z" } as any]);
  assert.deepEqual(r, { disparando: 1, resolvidos: 1 });
  assert.match(sqls[0].sql, /^INSERT INTO atlas.alertas_grafana .* ON CONFLICT \(chave\)/);
  assert.match(sqls[1].sql, /status='resolvido'/);
  assert.deepEqual(sqls[1].p, [["alerta-x"]]);
});

test("Grafana fora do ar ou redirect: nada é gravado (nada vira resolvido por engano)", async () => {
  for (const r of [{ status: 500 }, { status: 401 }, { status: 302, local: "http://outro.exemplo/" }]) {
    const g = await grafanaFalso(() => r);
    const sqls: string[] = [];
    try {
      const res = await cicloDeAlertas(lerMapaAlertas(pastaComAlertas(g.url))!, async (sql: string) => { sqls.push(sql); return []; });
      assert.equal(res.ok, false);
      assert.equal(sqls.filter((x) => !x.includes("alertas_grafana_leitura")).length, 0, `status ${r.status}`);
      assert.ok(!JSON.stringify(res).includes("tok-gf-1"));
    } finally { g.s.close(); }
  }
});

// ---- Revisão final do 3C ----

test("200 sem o batimento (Grafana reiniciando, proxy, permissão): nada é resolvido", async () => {
  const g = await grafanaFalso(() => ({ status: 200, corpo: [] }));
  const sqls: string[] = [];
  try {
    const r = await cicloDeAlertas(lerMapaAlertas(pastaComAlertas(g.url))!, async (sql: string) => { sqls.push(sql.replace(/\s+/g, " ").trim()); return []; });
    assert.equal(r.ok, false);
    assert.match(r.erro ?? "", /batimento/);
    assert.ok(!sqls.some((s) => s.includes("status='resolvido'")), "nada resolvido");
  } finally { g.s.close(); }
});

test("com o batimento: lê, grava e registra a leitura; o batimento não vira grupo", async () => {
  const g = await grafanaFalso(() => ({ status: 200, corpo: [batimento, alerta("a")] }));
  const sqls: string[] = [];
  try {
    const r = await cicloDeAlertas(lerMapaAlertas(pastaComAlertas(g.url))!, async (sql: string) => { sqls.push(sql.replace(/\s+/g, " ").trim()); return []; });
    assert.equal(r.ok, true);
    assert.equal(r.disparando, 1);
    assert.ok(sqls.some((s) => s.startsWith("INSERT INTO atlas.alertas_grafana_leitura")), "estado da leitura gravado");
  } finally { g.s.close(); }
});

test("leitura que falha também fica registrada, com o erro", async () => {
  const g = await grafanaFalso(() => ({ status: 401 }));
  const sqls: any[] = [];
  try {
    await cicloDeAlertas(lerMapaAlertas(pastaComAlertas(g.url))!, async (sql: string, p: any[] = []) => { sqls.push({ s: sql.replace(/\s+/g, " ").trim(), p }); return []; });
    const est = sqls.find((x) => x.s.startsWith("INSERT INTO atlas.alertas_grafana_leitura"));
    assert.ok(est);
    assert.equal(est.p[0], false);
    assert.match(est.p[1], /401/);
  } finally { g.s.close(); }
});

test("alerta que volta depois de resolvido perde o chamado antigo (reabre sem chamado)", async () => {
  const sqls: string[] = [];
  await gravarAlertas(async (sql: string) => { sqls.push(sql.replace(/\s+/g, " ").trim()); return []; }, [{ chave: "alerta-x", severidade: "aviso", ambiente: null, cluster: null, desde: "x" } as any]);
  assert.match(sqls[0], /chamado_key=CASE WHEN atlas.alertas_grafana.status='resolvido' THEN NULL/);
});
