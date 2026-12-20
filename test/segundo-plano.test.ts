/** A missão espera o comando que o agente deixou em segundo plano, em vez de encerrar e matá-lo. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { SegundoPlano } from "../src/core/motores/segundo-plano.ts";

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
function montar(prazoMs = 60, folgaMs = 20) {
  const fim: Array<{ motivo: string; rodando: string[] }> = [];
  return { fim, sp: new SegundoPlano({ prazoMs, folgaMs, encerrar: (motivo, rodando) => { fim.push({ motivo, rodando }); } }) };
}
const build = [{ task_id: "a", description: "npm run build" }];

test("sem comando em segundo plano, a missão termina na hora", () => {
  const { sp } = montar();
  assert.equal(sp.temQueEsperar(), false);
});

test("com um comando vivo, espera; ele termina, o agente volta, e nada encerra por fora", async () => {
  const { sp, fim } = montar();
  sp.mudou(build);
  assert.equal(sp.temQueEsperar(), true);
  sp.esperar(); sp.mudou([]); sp.agenteVoltou();
  await pausa(90);
  assert.deepEqual(fim, []);
  assert.equal(sp.temQueEsperar(), false);
});

test("o comando terminou e o agente não voltou: encerra depois da folga", async () => {
  const { sp, fim } = montar(500, 20);
  sp.mudou(build); sp.esperar(); sp.mudou([]);
  await pausa(50);
  assert.deepEqual(fim, [{ motivo: "vazio", rodando: [] }]);
});

test("o comando terminou enquanto o agente escrevia que ia esperar: ainda há um aviso a caminho, espera a folga", async () => {
  const { sp, fim } = montar(500, 20);
  sp.mudou(build); sp.agenteVoltou(); sp.mudou([]);
  assert.equal(sp.temQueEsperar(), true);
  sp.esperar();
  await pausa(50);
  assert.equal(fim.length, 1);
});

test("comando que nunca termina (um servidor): encerra no prazo e diz qual", async () => {
  const { sp, fim } = montar(30, 10);
  sp.mudou([{ task_id: "s", description: "npm run dev" }]); sp.esperar();
  await pausa(60);
  assert.deepEqual(fim, [{ motivo: "prazo", rodando: ["npm run dev"] }]);
});

test("parar: depois de interrompida, nenhum relógio sobra", async () => {
  const { sp, fim } = montar(20, 10);
  sp.mudou(build); sp.esperar(); sp.parar();
  await pausa(40);
  assert.deepEqual(fim, []);
});

test("turnoVazio: ao retomar com um comando morto, o harness dá baixa nele num turno sem modelo, que não é a resposta", async () => {
  const { turnoVazio } = await import("../src/core/motores/segundo-plano.ts");
  assert.equal(turnoVazio({ subtype: "success", num_turns: 0, result: "" }), true);
  assert.equal(turnoVazio({ subtype: "success", num_turns: 0 }), true);
  assert.equal(turnoVazio({ subtype: "success", num_turns: 1, result: "" }), false, "o modelo rodou, mesmo calado");
  assert.equal(turnoVazio({ subtype: "success", num_turns: 0, result: "contexto compactado" }), false, "comando local com resposta");
  assert.equal(turnoVazio({ subtype: "error_max_turns", num_turns: 0 }), false);
});
