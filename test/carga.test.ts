import { test } from "node:test";
import assert from "node:assert/strict";
import { cargaDaTripulacao } from "../src/core/carga.ts";

const AGORA = new Date("2026-12-18T12:00:00Z");
const m = (id: number, agente: string, estado: string, custo: number, dias: number) => ({ id, agente, estado, custo_usd: String(custo), criada_em: new Date(AGORA.getTime() - dias * 86400000).toISOString() });

test("cargaDaTripulacao: por agente, esperando você primeiro, depois em andamento; período e custo", () => {
  const missoes = [m(1, "implementador", "rodando", 0.5, 0), m(2, "implementador", "concluida", 1.25, 2), m(3, "revisor-de-mr", "aguardando", 0.1, 0),
    m(4, "revisor-de-mr", "falhou", 0.2, 1), m(5, "vigia-de-pipeline", "concluida", 3, 20), m(6, "testes", "concluida", 0.3, 3)];
  const r = cargaDaTripulacao(missoes, [3], 7, AGORA);
  assert.deepEqual(r.map((x) => x.agente), ["revisor-de-mr", "implementador", "testes"]);
  assert.deepEqual(r[0], { agente: "revisor-de-mr", andamento: 1, esperando: 1, concluidas: 0, falhadas: 1, custo_usd: 0.3 });
  assert.deepEqual(r[1], { agente: "implementador", andamento: 1, esperando: 0, concluidas: 1, falhadas: 0, custo_usd: 1.75 });
  assert.equal(cargaDaTripulacao([], [], 7, AGORA).length, 0);
});
