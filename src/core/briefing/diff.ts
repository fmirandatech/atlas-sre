/**
 * Cálculo dos deltas entre o snapshot de hoje e o anterior.
 *
 * Isto é DETERMINÍSTICO de propósito. "Desbloqueou desde ontem" é uma afirmação
 * factual sobre dois estados gravados, e precisa dar o mesmo resultado toda vez —
 * não pode depender de o LLM ter reparado. O agente recebe estes deltas prontos
 * e faz o que ele faz melhor: julgar o que importa.
 */
import { q } from "../../db/client.ts";
import type { Delta } from "./persist.ts";

type JiraRow = {
  key: string; origem: string; summary: string | null; status: string | null;
  status_category: string | null; priority: string | null; url: string | null;
  blocked_by: { key: string; status: string | null; category: string | null }[];
  last_comment: { id: string; author: string | null; ts: string | null } | null;
  mentioned_me: boolean; assignee: string | null;
};

type GlRow = {
  kind: string; ext_id: string; title: string | null; state: string | null;
  action_name: string | null; papel: string | null; approved: boolean | null;
  has_conflicts: boolean | null; pipeline_status: string | null; url: string | null;
  last_note: { id: string; author: string | null } | null;
  project_path: string | null;
};

/** Um bloqueador só deixa de bloquear quando entra na categoria Done. */
function aindaBloqueia(b: { category: string | null }): boolean {
  return (b.category ?? "").toLowerCase() !== "done";
}

function refGitlab(r: GlRow): string {
  return r.kind === "todo" ? `todo:${r.ext_id}` : `${r.project_path ?? "?"}!${r.ext_id.split("!")[1]}`;
}

export async function computeDeltas(snapshotId: string, previousId: string | null): Promise<Delta[]> {
  const deltas: Delta[] = [];

  const hojeJira = await q<JiraRow>(
    `SELECT key,origem,summary,status,status_category,priority,url,blocked_by,last_comment,mentioned_me,assignee
       FROM bom_dia.jira_issues WHERE snapshot_id=$1`, [snapshotId]);
  const hojeGl = await q<GlRow>(
    `SELECT kind,ext_id,title,state,action_name,papel,approved,has_conflicts,pipeline_status,url,last_note,project_path
       FROM bom_dia.gitlab_items WHERE snapshot_id=$1`, [snapshotId]);

  // Primeiro run: sem base de comparação, tudo é "novo" — dizer isso
  // explicitamente é melhor que devolver zero deltas e parecer um dia parado.
  if (!previousId) {
    for (const j of hojeJira) {
      deltas.push({ source: "jira", ref: j.key, titulo: j.summary, url: j.url, change: "novo",
                    depois: { status: j.status, origem: j.origem } });
    }
    for (const g of hojeGl) {
      deltas.push({ source: "gitlab", ref: refGitlab(g), titulo: g.title, url: g.url, change: "novo",
                    depois: { state: g.state, papel: g.papel, action_name: g.action_name } });
    }
    return deltas;
  }

  const ontemJira = await q<JiraRow>(
    `SELECT key,origem,summary,status,status_category,priority,url,blocked_by,last_comment,mentioned_me,assignee
       FROM bom_dia.jira_issues WHERE snapshot_id=$1`, [previousId]);
  const ontemGl = await q<GlRow>(
    `SELECT kind,ext_id,title,state,action_name,papel,approved,has_conflicts,pipeline_status,url,last_note,project_path
       FROM bom_dia.gitlab_items WHERE snapshot_id=$1`, [previousId]);

  // --- Jira. Indexado por key (e não por key+origem): mudar de watcher para
  // assigned é uma MUDANÇA a reportar, não um item novo mais um removido.
  const ontemPorKey = new Map(ontemJira.map((j) => [j.key, j]));
  const hojePorKey = new Map(hojeJira.map((j) => [j.key, j]));

  for (const j of hojeJira) {
    const antes = ontemPorKey.get(j.key);
    const base = { source: "jira" as const, ref: j.key, titulo: j.summary, url: j.url };

    if (!antes) {
      deltas.push({ ...base, change: "novo", depois: { status: j.status, origem: j.origem } });
      if (j.mentioned_me) deltas.push({ ...base, change: "mencionado" });
      continue;
    }

    // O sinal pedido explicitamente pelo operador: ontem havia bloqueador aberto,
    // hoje não há mais nenhum.
    const bloqueavaAntes = (antes.blocked_by ?? []).some(aindaBloqueia);
    const bloqueiaHoje = (j.blocked_by ?? []).some(aindaBloqueia);
    if (bloqueavaAntes && !bloqueiaHoje) {
      deltas.push({ ...base, change: "desbloqueou", antes: antes.blocked_by, depois: j.blocked_by });
    } else if (!bloqueavaAntes && bloqueiaHoje) {
      deltas.push({ ...base, change: "bloqueou", antes: antes.blocked_by, depois: j.blocked_by });
    }

    if (antes.status !== j.status) {
      deltas.push({ ...base, change: "status", antes: { status: antes.status }, depois: { status: j.status } });
    }
    if (antes.priority !== j.priority) {
      deltas.push({ ...base, change: "prioridade", antes: { priority: antes.priority }, depois: { priority: j.priority } });
    }
    if (antes.origem !== "assigned" && j.origem === "assigned") {
      deltas.push({ ...base, change: "atribuido", antes: { origem: antes.origem }, depois: { origem: j.origem } });
    }
    // Comparação por ID do comentário, não por timestamp: o `updated` do issue
    // muda por qualquer edição de campo e daria falso positivo todo dia.
    if (j.last_comment && j.last_comment.id !== antes.last_comment?.id) {
      deltas.push({ ...base, change: "comentario-novo",
                    antes: antes.last_comment, depois: j.last_comment });
    }
    if (j.mentioned_me && !antes.mentioned_me) deltas.push({ ...base, change: "mencionado" });
  }

  // Saiu da lista: fechado, reatribuído, ou deixou de te envolver.
  for (const j of ontemJira) {
    if (!hojePorKey.has(j.key)) {
      deltas.push({ source: "jira", ref: j.key, titulo: j.summary, url: j.url,
                    change: "removido", antes: { status: j.status } });
    }
  }

  // --- GitLab
  const ontemGlPorId = new Map(ontemGl.map((g) => [`${g.kind}:${g.ext_id}`, g]));
  const hojeGlIds = new Set(hojeGl.map((g) => `${g.kind}:${g.ext_id}`));

  for (const g of hojeGl) {
    const antes = ontemGlPorId.get(`${g.kind}:${g.ext_id}`);
    const base = { source: "gitlab" as const, ref: refGitlab(g), titulo: g.title, url: g.url };

    if (!antes) {
      deltas.push({ ...base, change: "novo",
                    depois: { state: g.state, papel: g.papel, action_name: g.action_name } });
      continue;
    }
    if (g.approved === true && antes.approved !== true) {
      deltas.push({ ...base, change: "mr-aprovada", antes: { approved: antes.approved }, depois: { approved: true } });
    }
    if (g.has_conflicts === true && antes.has_conflicts !== true) {
      deltas.push({ ...base, change: "conflito" });
    }
    if (g.pipeline_status === "failed" && antes.pipeline_status !== "failed") {
      deltas.push({ ...base, change: "pipeline-quebrou",
                    antes: { pipeline: antes.pipeline_status }, depois: { pipeline: g.pipeline_status } });
    }
    if (g.last_note && g.last_note.id !== antes.last_note?.id) {
      deltas.push({ ...base, change: "comentario-novo", antes: antes.last_note, depois: g.last_note });
    }
    if (antes.state !== g.state) {
      deltas.push({ ...base, change: "status", antes: { state: antes.state }, depois: { state: g.state } });
    }
  }

  for (const g of ontemGl) {
    if (!hojeGlIds.has(`${g.kind}:${g.ext_id}`)) {
      deltas.push({ source: "gitlab", ref: refGitlab(g), titulo: g.title, url: g.url,
                    change: "removido", antes: { state: g.state } });
    }
  }

  return deltas;
}
