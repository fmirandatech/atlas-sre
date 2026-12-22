/** A mission run counts from the moment it leaves the queue, not from when the agent opens. Temporary database only (ATLAS_TESTE_DB=1). */
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";

const skip = !process.env.ATLAS_TESTE_DB;
process.env.ATLAS_MISSOES_SIMULTANEAS = "2";
const { q, pool } = await import("../src/db/client.ts");
const m = await import("../src/core/missoes.ts");
after(async () => { await pool.end(); });

// An engine with no model behind it: records what it was asked to start, and ends when the test says so.
const iniciadas: { id: number; modo?: string }[] = [];
const vivas = new Map<number, () => void>();
m.MOTORES.claude = {
  ...m.MOTORES.claude, configurado: () => true,
  iniciar(o) {
    iniciadas.push({ id: o.missaoId, modo: o.modo });
    const terminado = new Promise<any>((fim) => vivas.set(o.missaoId, () => {
      vivas.delete(o.missaoId); fim({ ok: true, texto: "## Plano\n1. x", sessao: `s-${o.missaoId}`, custoUsd: 0, turnos: 1 });
    }));
    return { enviar() {}, async interromper() { vivas.get(o.missaoId)?.(); }, terminado };
  },
};
const vezes = (id: number) => iniciadas.filter((x) => x.id === id).length;
const estado = async (id: number) => (await q<any>(`SELECT estado FROM atlas.missoes WHERE id=$1`, [id]))[0].estado as string;
const nova = async (o: object = {}) => Number(await m.criarMissao({ pedido: "x", agente: "atlas", ...o }));
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function ate(cond: () => unknown, oQue: string) {
  for (let i = 0; i < 200; i++) { if (await cond()) return; await pausa(25); }
  assert.fail(`did not happen in 5 s: ${oQue}`);
}
/** Holds every run in its preparation: it reads atlas.anexos before opening the agent. */
async function segurarPreparacao() {
  const c = new pg.Client(pool.options as pg.ClientConfig);   // its own connection: waiting runs may take the whole pool
  await c.connect();
  await c.query("BEGIN"); await c.query("LOCK TABLE atlas.anexos IN ACCESS EXCLUSIVE MODE");
  return async () => { await c.query("COMMIT"); await c.end(); };
}
let migrado = false;
beforeEach(async () => {
  if (skip) return;
  if (!migrado) { await (await import("../src/db/migrate.ts")).migrate(); migrado = true; }
  for (const f of [...vivas.values()]) f();
  await ate(async () => { for (const f of [...vivas.values()]) f(); return !(await q(`SELECT 1 FROM atlas.missoes WHERE estado IN ('fila','rodando')`)).length; }, "previous missions ended");
});

test("missions still being prepared count towards the limit", { skip, timeout: 20_000 }, async () => {
  const soltar = await segurarPreparacao();
  const ids: number[] = [];
  try {
    for (let i = 0; i < 3; i++) ids.push(await nova());
    await pausa(500);
    assert.deepEqual(await Promise.all(ids.map(estado)), ["rodando", "rodando", "fila"]);
  } finally { await soltar(); }
  await ate(() => vivas.size === 2, "two agents open");
  vivas.get(ids[0])!();
  await ate(() => vezes(ids[2]) === 1, "the next one leaves the queue");
  assert.equal(vivas.size, 2);
});

test("interrupting during the preparation keeps the agent from opening, and frees the slot", { skip, timeout: 20_000 }, async () => {
  const soltar = await segurarPreparacao();
  let id: number;
  try {
    id = await nova();
    await ate(async () => (await estado(id)) === "rodando", "left the queue");
    await pausa(200);
    assert.equal(await m.interromper(id), true);
  } finally { await soltar(); }
  await ate(() => !m.estaAtiva(id), "the run ended");
  await pausa(300);
  assert.equal(vezes(id), 0);
  assert.equal(await estado(id), "cancelada");
  const outras = [await nova(), await nova()];
  await ate(() => outras.every((x) => vezes(x) === 1), "both slots are free");
});

test("a second message during the preparation does not open the same session twice", { skip, timeout: 20_000 }, async () => {
  const id = await nova();
  await ate(() => vivas.has(id), "agent open");
  vivas.get(id)!();
  await ate(async () => (await estado(id)) === "concluida", "finished");
  const soltar = await segurarPreparacao();
  try {
    assert.equal(await m.continuar(id, "one"), true);
    assert.equal(m.estaAtiva(id), true);
    assert.equal(await m.continuar(id, "two"), false);
  } finally { await soltar(); }
  await ate(() => vivas.has(id), "agent open again");
  await pausa(300);
  assert.equal(vezes(id), 2);
});

test("a mode changed during the preparation is the one the agent opens with", { skip, timeout: 20_000 }, async () => {
  const soltar = await segurarPreparacao();
  let id: number;
  try {
    id = await nova({ autonomia: "livre" });
    await ate(async () => (await estado(id)) === "rodando", "left the queue");
    await m.mudarModo(id, "leitura");
  } finally { await soltar(); }
  await ate(() => vezes(id) === 1, "agent open");
  assert.equal(iniciadas.find((x) => x.id === id)!.modo, "plan");
});

test("an approved plan opens able to execute; one sent back opens read-only", { skip, timeout: 20_000 }, async () => {
  const id = await nova({ autonomia: "plano" });
  for (const [decisao, modo] of [["refazer", "plan"], ["aprovar", "default"]] as const) {
    await ate(() => vivas.has(id), "agent open");
    vivas.get(id)!();
    await ate(async () => (await estado(id)) === "aguardando", "plan ready");
    const antes = vezes(id);
    assert.deepEqual(await m.decidirPlano(id, decisao, null), { ok: true });
    await ate(() => vezes(id) === antes + 1, "agent open again");
    assert.equal(iniciadas.filter((x) => x.id === id).at(-1)!.modo, modo, decisao);
  }
});
