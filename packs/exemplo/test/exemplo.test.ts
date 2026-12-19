/** Pacote de exemplo: limiares e candidatos a finding (funções puras). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { severidade, nomeLocal } from "../medir.ts";
import { candidatos } from "../sensor.ts";
import pacote from "../pacote.ts";

test("severidade pelos limiares", () => {
  assert.equal(severidade(79.9, 80, 90), "ok");
  assert.equal(severidade(85, 80, 90), "warn");
  assert.equal(severidade(95, 80, 90), "crit");
});

test("nome local vira hostname válido para o portão", () => {
  assert.match(nomeLocal("minha.maquina.lan"), /^[A-Z0-9][A-Z0-9-]{2,30}$/);
  assert.equal(nomeLocal("pc_1"), "PC-1");
});

test("disco cheio e carga alta viram candidatos; normal não", () => {
  const disco = (p: number) => ({ montagem: "/", total_gb: 100, livre_gb: 100 - p, usado_pct: p });
  const carga = (l: number) => ({ cpus: 4, load1: l * 4, load5: l * 4, load15: l * 4, load5_por_cpu: l });
  assert.equal(candidatos("PC-1", [disco(50)], carga(0.2)).length, 0);
  const c = candidatos("PC-1", [disco(92)], carga(2));
  assert.deepEqual(c.map((x) => [x.familia, x.severity]), [["disco", "crit"], ["load", "warn"]]);
});

test("manifesto: id, estação com script e agenda para o instalador", () => {
  assert.equal(pacote.id, "exemplo");
  assert.ok(pacote.estacoes!.every((e) => e.script && e.agenda && e.servico.startsWith("atlas-")));
});
