import { test } from "node:test";
import assert from "node:assert/strict";
import { montarIniciativas, escolherAgente } from "../src/core/iniciativas.ts";

const trip = [{ id: "atlas", nome: "Atlas" }, { id: "vigia-de-pipeline", nome: "Vigia", cargo: "Vigia de pipeline" }, { id: "plantao", nome: "Plantão", cargo: "Plantão de alertas" }];
const agora = new Date("2026-12-17T12:00:00Z");

test("escolherAgente: quem combina com o trabalho; senão o Atlas", () => {
  assert.equal(escolherAgente(trip as any, /pipeline/i).id, "vigia-de-pipeline");
  assert.equal(escolherAgente(trip as any, /alerta|plant/i).id, "plantao");
  assert.equal(escolherAgente([{ id: "atlas", nome: "Atlas" }] as any, /pipeline/i).id, "atlas");
});

test("montarIniciativas: falha de pipeline e alerta viram cartões; com missão, chamado ou dispensado, não", () => {
  const falhas = [
    { id: 10, projeto_caminho: "loja/api", ref: "main", job_nome: "test", classe: "aplicacao", dica: "teste quebrou", falhou_em: "2026-12-17T10:00:00Z", pipeline_id: "5" },
    { id: 11, projeto_caminho: "loja/api", ref: "main", job_nome: "lint", classe: "aplicacao", dica: null, falhou_em: "2026-12-17T10:00:00Z", pipeline_id: "5" },
    { id: 12, projeto_caminho: "loja/web", ref: "main", job_nome: "build", classe: "infra", dica: null, falhou_em: "2026-12-10T10:00:00Z", pipeline_id: "9" },
    { id: 13, projeto_caminho: "loja/worker", ref: "dev", job_nome: "build", classe: "infra", dica: null, falhou_em: "2026-12-17T09:00:00Z", pipeline_id: "7" },
  ];
  const alertas = [
    { chave: "alerta-disco-prd", severidade: "critical", dados: { resumo: "disco cheio" }, chamado_key: null },
    { chave: "alerta-cpu", severidade: "warning", dados: { resumo: "cpu" }, chamado_key: "X-1" },
  ];
  const missoes = [{ contexto_tipo: "pipeline", contexto_ref: "13" }];
  const c = montarIniciativas({ falhas, alertas, missoes, dispensadas: ["grafana:nada"], tripulacao: trip as any, agora });
  assert.deepEqual(c.map((x) => x.chave), ["grafana:alerta-disco-prd", "pipeline:10"]);
  const p = c.find((x) => x.chave === "pipeline:10")!;
  assert.equal(p.agente, "vigia-de-pipeline");
  assert.equal(p.contexto_tipo, "pipeline"); assert.equal(p.contexto_ref, "10");
  assert.match(p.titulo, /loja\/api/);
  assert.equal(c[0].agente, "plantao");
  assert.equal(montarIniciativas({ falhas, alertas, missoes, dispensadas: ["pipeline:10", "grafana:alerta-disco-prd"], tripulacao: trip as any, agora }).length, 0);
});
