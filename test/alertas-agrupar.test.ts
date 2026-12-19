import { test } from "node:test";
import assert from "node:assert/strict";
import { lerMapaAlertas } from "../src/core/alertas/mapa.ts";
import { agruparAlertas, ambienteDoAlerta, chaveDoGrupo, linkDaRegra, type AlertaBruto } from "../src/core/alertas/agrupar.ts";
import { pastaComAlertas } from "./fixtures/mapa-alertas.ts";

const BASE = "https://grafana.exemplo";
const M = lerMapaAlertas(pastaComAlertas(BASE))!;
const disco = (inst: string, v: number, desde = "2026-11-16T23:57:10.000Z"): AlertaBruto => ({
  labels: { __alert_rule_uid__: "loja-disco-aviso-app", alertname: "Filesystem acima de 80% [loja-app]", ambiente: "prd", chamado: "nao", cluster: "loja-app",
    dominio: "loja", grafana_folder: "Alertas Loja", instance: inst, severidade: "aviso", loja_cluster: "app" },
  annotations: { resumo: `/var em ${inst} passou de 80%`, __values__: JSON.stringify({ A: v, B: v, C: 1 }) },
  startsAt: desde, fingerprint: inst, generatorURL: "http://grafana:3000/alerting/grafana/x/view", status: { state: "active" },
});

test("agrupa por regra + cluster e conta cada alvo uma vez (porte do legado)", () => {
  const g = agruparAlertas(M, [disco("host-exemplo-07", 82.2), disco("host-exemplo-08", 85), disco("host-exemplo-07", 82.2)]);
  assert.equal(g.length, 1);
  assert.equal(g[0].chave, "alerta-filesystem-acima-de-80---loja-app--loja-app");
  assert.deepEqual(g[0].ocorrencias.map((o) => o.alvo), ["host-exemplo-07", "host-exemplo-08"]);
  assert.equal(g[0].ocorrencias[0].valor, "82.2");
  assert.equal(g[0].ambiente, "prod");
  assert.equal(g[0].link, `${BASE}/alerting/grafana/loja-disco-aviso-app/view`);
  assert.equal(g[0].quer_chamado, false);
  assert.equal(g[0].pasta, "Alertas Loja");
});

test("crítico vem antes; severidade do grupo é a pior; silenciado só se todos", () => {
  const crit = { ...disco("A", 99), labels: { ...disco("A", 99).labels, alertname: "Outro", severidade: "critica" } };
  const g = agruparAlertas(M, [disco("X", 81), crit]);
  assert.equal(g[0].nome, "Outro");
  assert.equal(g[0].severidade, "critica");
  const s = agruparAlertas(M, [{ ...disco("X", 81), status: { state: "suppressed" } }, disco("Y", 82)]);
  assert.equal(s[0].silenciado, false);
});

test("ignora não ativo e o batimento", () => {
  assert.equal(agruparAlertas(M, [{ ...disco("X", 81), status: { state: "unprocessed" } }]).length, 0);
  const b = { ...disco("X", 1), labels: { ...disco("X", 1).labels, __alert_rule_uid__: "vigilia-batimento-global", alertname: "Batimento [hub]" } };
  assert.equal(agruparAlertas(M, [b]).length, 0);
});

test("ambiente pelo valor e pelo regex do cluster; chave e link", () => {
  assert.equal(ambienteDoAlerta(M, { ambiente: "hmg" }), "staging");
  assert.equal(ambienteDoAlerta(M, { ambiente: "hmg", cluster: "loja-teste" }), "teste");
  assert.equal(ambienteDoAlerta(M, {}), null);
  assert.equal(chaveDoGrupo(M, { alertname: "Latencia p95 [x-hmg]", cluster: "x-hmg" }), "alerta-latencia-p95--x-hmg--x-hmg");
  assert.equal(linkDaRegra(BASE, null, "http://g:3000/x"), "http://g:3000/x");
});

test("mapa sem url ou com regex inválido lança", () => {
  assert.throws(() => lerMapaAlertas(pastaComAlertas("")), /grafana.url/);

});
