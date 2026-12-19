/**
 * Testes do cálculo de deltas.
 *
 * Usam snapshots sintéticos com ref_date no futuro distante, para nunca colidir
 * com os briefings reais; o teardown apaga tudo (o CASCADE cuida das filhas).
 *
 * Rodar: node --test test/
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { q, pool } from "../src/db/client.ts";

// Roda só num banco temporário preparado pelo executor (ATLAS_TESTE_BRIEFING_DB=1 com ATLAS_DB_NAME apontando
// para ele); sem isso, pulado: nunca toca o banco de um pacote real.
const pular = !process.env.ATLAS_TESTE_BRIEFING_DB;
import { computeDeltas } from "../src/core/briefing/diff.ts";
import { herdarEstadoAnterior, herdarFonte } from "../src/core/briefing/persist.ts";

const ONTEM = "2099-01-01";
const HOJE = "2099-01-02";
let idOntem: string, idHoje: string;

async function novoSnapshot(refDate: string): Promise<string> {
  const [row] = await q<{ id: string }>(
    `INSERT INTO bom_dia.snapshots (kind, ref_date, status) VALUES ('daily',$1,'ok')
     ON CONFLICT (kind, ref_date) DO UPDATE SET status='ok' RETURNING id`, [refDate]);
  await q(`DELETE FROM bom_dia.jira_issues WHERE snapshot_id=$1`, [row.id]);
  await q(`DELETE FROM bom_dia.gitlab_items WHERE snapshot_id=$1`, [row.id]);
  return row.id;
}

async function jira(snapshotId: string, o: Record<string, unknown>) {
  await q(
    `INSERT INTO bom_dia.jira_issues
       (snapshot_id,key,origem,summary,status,status_category,priority,blocked_by,last_comment,mentioned_me,url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [snapshotId, o.key, o.origem ?? "assigned", o.summary ?? "t", o.status ?? "ABERTO",
     o.status_category ?? "To Do", o.priority ?? "Medium",
     JSON.stringify(o.blocked_by ?? []),
     o.last_comment ? JSON.stringify(o.last_comment) : null,
     o.mentioned_me ?? false, o.url ?? null],
  );
}

async function gl(snapshotId: string, o: Record<string, unknown>) {
  await q(
    `INSERT INTO bom_dia.gitlab_items
       (snapshot_id,kind,ext_id,project_path,title,state,approved,has_conflicts,pipeline_status,last_note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [snapshotId, o.kind ?? "mr", o.ext_id, o.project_path ?? "grupo/proj", o.title ?? "MR",
     o.state ?? "opened", o.approved ?? null, o.has_conflicts ?? null,
     o.pipeline_status ?? null, o.last_note ? JSON.stringify(o.last_note) : null],
  );
}

before(async () => {
  if (pular) return;
  idOntem = await novoSnapshot(ONTEM);
  idHoje = await novoSnapshot(HOJE);
});

after(async () => {
  if (pular) { await pool.end(); return; }
  await q(`DELETE FROM bom_dia.snapshots WHERE ref_date IN ($1,$2)`, [ONTEM, HOJE]);
  await pool.end();
});

test("estado idêntico não gera nenhum delta", { skip: pular }, async () => {
  await jira(idOntem, { key: "PROJ-1" });
  await jira(idHoje, { key: "PROJ-1" });
  const d = await computeDeltas(idHoje, idOntem);
  assert.equal(d.length, 0, "um snapshot igual ao anterior não pode inventar mudança");
});

test("desbloqueou: todos os bloqueadores entraram em Done", { skip: pular }, async () => {
  await jira(idOntem, { key: "PROJ-2", blocked_by: [{ key: "PROJ-9", status: "ABERTO", category: "In Progress" }] });
  await jira(idHoje,  { key: "PROJ-2", blocked_by: [{ key: "PROJ-9", status: "RESOLVIDO", category: "Done" }] });
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(d.some((x) => x.ref === "PROJ-2" && x.change === "desbloqueou"));
});

test("bloqueador ainda aberto NÃO conta como desbloqueio", { skip: pular }, async () => {
  await jira(idOntem, { key: "PROJ-3", blocked_by: [{ key: "A", status: "x", category: "In Progress" }, { key: "B", status: "y", category: "In Progress" }] });
  await jira(idHoje,  { key: "PROJ-3", blocked_by: [{ key: "A", status: "ok", category: "Done" }, { key: "B", status: "y", category: "In Progress" }] });
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(!d.some((x) => x.ref === "PROJ-3" && x.change === "desbloqueou"),
    "com um bloqueador ainda aberto o item continua bloqueado");
});

test("bloqueou: item passou a ter bloqueador", { skip: pular }, async () => {
  await jira(idOntem, { key: "PROJ-4", blocked_by: [] });
  await jira(idHoje,  { key: "PROJ-4", blocked_by: [{ key: "Z", status: "ABERTO", category: "To Do" }] });
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(d.some((x) => x.ref === "PROJ-4" && x.change === "bloqueou"));
});

test("comentário novo é detectado por ID, não por timestamp", { skip: pular }, async () => {
  await jira(idOntem, { key: "PROJ-5", last_comment: { id: "100", author: "A", ts: "2099-01-01" } });
  await jira(idHoje,  { key: "PROJ-5", last_comment: { id: "101", author: "B", ts: "2099-01-02" } });
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(d.some((x) => x.ref === "PROJ-5" && x.change === "comentario-novo"));
});

test("mesmo comentário não vira delta", { skip: pular }, async () => {
  const c = { id: "200", author: "A", ts: "2099-01-01" };
  await jira(idOntem, { key: "PROJ-6", last_comment: c });
  await jira(idHoje,  { key: "PROJ-6", last_comment: c });
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(!d.some((x) => x.ref === "PROJ-6" && x.change === "comentario-novo"));
});

test("mudança de status e de origem (watcher -> assigned)", { skip: pular }, async () => {
  await jira(idOntem, { key: "PROJ-7", origem: "watcher", status: "PENDENTE" });
  await jira(idHoje,  { key: "PROJ-7", origem: "assigned", status: "EM ANDAMENTO" });
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(d.some((x) => x.ref === "PROJ-7" && x.change === "status"));
  assert.ok(d.some((x) => x.ref === "PROJ-7" && x.change === "atribuido"));
  assert.ok(!d.some((x) => x.ref === "PROJ-7" && x.change === "novo"),
    "trocar de origem é mudança, não item novo");
});

test("item que sumiu vira 'removido'", { skip: pular }, async () => {
  await jira(idOntem, { key: "PROJ-8" });
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(d.some((x) => x.ref === "PROJ-8" && x.change === "removido"));
});

test("MR aprovada, conflito e pipeline quebrado", { skip: pular }, async () => {
  await gl(idOntem, { ext_id: "1!10", approved: false, has_conflicts: false, pipeline_status: "success" });
  await gl(idHoje,  { ext_id: "1!10", approved: true,  has_conflicts: true,  pipeline_status: "failed" });
  const d = await computeDeltas(idHoje, idOntem);
  const changes = d.filter((x) => x.ref.endsWith("!10")).map((x) => x.change);
  assert.ok(changes.includes("mr-aprovada"));
  assert.ok(changes.includes("conflito"));
  assert.ok(changes.includes("pipeline-quebrou"));
});

test("herdarEstadoAnterior preserva enriquecimento não recoletado", { skip: pular }, async () => {
  // Simula o corte por sinceIso: hoje o item veio sem comentário nem approved.
  await jira(idOntem, { key: "PROJ-20", last_comment: { id: "500", author: "A", ts: "2099-01-01" } });
  await jira(idHoje,  { key: "PROJ-20", last_comment: null });
  await gl(idOntem, { ext_id: "2!20", approved: true, last_note: { id: "700", author: "A" } });
  await gl(idHoje,  { ext_id: "2!20", approved: null, last_note: null });

  await herdarEstadoAnterior(idHoje, idOntem);

  const [j] = await q<any>(
    `SELECT last_comment->>'id' AS cid FROM bom_dia.jira_issues WHERE snapshot_id=$1 AND key='PROJ-20'`, [idHoje]);
  assert.equal(j.cid, "500", "o comentário de ontem tem que sobreviver ao snapshot de hoje");
  const [g] = await q<any>(
    `SELECT approved FROM bom_dia.gitlab_items WHERE snapshot_id=$1 AND ext_id='2!20'`, [idHoje]);
  assert.equal(g.approved, true, "uma MR aprovada não pode 'desaprovar' só porque não foi recoletada");

  // E o diff, depois da herança, não pode enxergar mudança nenhuma.
  const d = await computeDeltas(idHoje, idOntem);
  assert.ok(!d.some((x) => x.ref === "PROJ-20" && x.change === "comentario-novo"));
  assert.ok(!d.some((x) => x.ref.endsWith("!20") && x.change === "mr-aprovada"));
});

test("primeiro run marca tudo como novo", { skip: pular }, async () => {
  await jira(idHoje, { key: "PROJ-30" });
  const d = await computeDeltas(idHoje, null);
  assert.ok(d.every((x) => x.change === "novo"));
  assert.ok(d.length > 0);
});

test("fonte que falhou herda o retrato anterior: nada vira 'removido'", { skip: pular }, async () => {
  await gl(idOntem, { ext_id: "9!1", kind: "mr", title: "MR herdado" });
  await q(`DELETE FROM bom_dia.gitlab_items WHERE snapshot_id=$1`, [idHoje]);
  assert.equal(await herdarFonte(idHoje, idOntem, "gitlab"), (await q(`SELECT 1 FROM bom_dia.gitlab_items WHERE snapshot_id=$1`, [idOntem])).length);
  const deltas = await computeDeltas(idHoje, idOntem);
  assert.equal(deltas.filter((d) => d.source === "gitlab" && d.change === "removido").length, 0);
});
