/**
 * Montagem do dossiê que vai no prompt do agente.
 *
 * É texto compacto e não JSON cru de propósito: o payload bruto do Jira tem
 * dezenas de campos irrelevantes por chamado e encheria a janela de contexto com
 * ruído. O que não couber aqui o agente busca sob demanda com `detalhe_jira` /
 * `detalhe_gitlab` — é para isso que as ferramentas existem.
 */
import { q } from "../../db/client.ts";

const MAX_ITENS_SEM_MUDANCA = 40;

function linhaJira(j: any): string {
  const partes = [
    `${j.key} [${j.origem}]`,
    j.status ? `${j.status} (${j.status_category})` : "sem status",
    j.priority ?? "sem prioridade",
    (j.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 110),
  ];
  const extra: string[] = [];
  if (j.epic_key) extra.push(`épico ${j.epic_key}`);
  const bloqueadores = (j.blocked_by ?? []).filter((b: any) => (b.category ?? "").toLowerCase() !== "done");
  if (bloqueadores.length) extra.push(`BLOQUEADO por ${bloqueadores.map((b: any) => `${b.key} (${b.status})`).join(", ")}`);
  else if ((j.blocked_by ?? []).length) extra.push(`bloqueadores todos concluídos: ${j.blocked_by.map((b: any) => b.key).join(", ")}`);
  if (j.mentioned_me) extra.push("MENCIONOU VOCÊ");
  if (j.last_comment) {
    extra.push(`último comentário ${j.last_comment.ts?.slice(0, 10) ?? "?"} por ${j.last_comment.author}: "${String(j.last_comment.snippet ?? "").replace(/\s+/g, " ").slice(0, 160)}"`);
  }
  if (j.updated_at) extra.push(`atualizado ${String(j.updated_at).slice(0, 10)}`);
  return `- ${partes.join(" · ")}${extra.length ? `\n    ${extra.join(" · ")}` : ""}`;
}

function linhaGitlab(g: any): string {
  const cabeca = g.kind === "todo"
    ? `todo:${g.ext_id} [${g.action_name}]`
    : `${g.ext_id} [${g.papel}]`;
  const extra: string[] = [];
  if (g.project_path) extra.push(g.project_path);
  if (g.approved === true) extra.push("APROVADA");
  if (g.has_conflicts === true) extra.push("COM CONFLITO");
  if (g.pipeline_status) extra.push(`pipeline ${g.pipeline_status}`);
  if (g.notes_count) extra.push(`${g.notes_count} comentários`);
  if (g.last_note) extra.push(`último: ${g.last_note.author} "${String(g.last_note.snippet ?? "").replace(/\s+/g, " ").slice(0, 140)}"`);
  if (g.updated_at) extra.push(`atualizado ${String(g.updated_at).slice(0, 10)}`);
  return `- ${cabeca} · ${(g.title ?? "").replace(/\s+/g, " ").slice(0, 100)}${extra.length ? `\n    ${extra.join(" · ")}` : ""}`;
}

const ROTULO_DELTA: Record<string, string> = {
  novo: "NOVO",
  removido: "saiu da lista (fechado, reatribuído ou não te envolve mais)",
  desbloqueou: "DESBLOQUEOU — os bloqueadores foram concluídos",
  bloqueou: "passou a estar BLOQUEADO",
  status: "mudou de status",
  prioridade: "mudou de prioridade",
  atribuido: "foi ATRIBUÍDO A VOCÊ",
  mencionado: "MENCIONARAM VOCÊ",
  "comentario-novo": "comentário novo",
  "mr-aprovada": "MR APROVADA",
  conflito: "MR passou a ter CONFLITO",
  "pipeline-quebrou": "pipeline QUEBROU",
};

function linhaDelta(d: any): string {
  const rotulo = ROTULO_DELTA[d.change] ?? d.change;
  const detalhe =
    d.change === "status" ? ` (${d.antes?.status ?? d.antes?.state ?? "?"} -> ${d.depois?.status ?? d.depois?.state ?? "?"})`
    : d.change === "comentario-novo" ? ` (por ${d.depois?.author ?? "?"})`
    : d.change === "desbloqueou" ? ` (era: ${(d.antes ?? []).map((b: any) => b.key).join(", ")})`
    : "";
  return `- ${d.ref}: ${rotulo}${detalhe} — ${(d.titulo ?? "").replace(/\s+/g, " ").slice(0, 90)}`;
}

export async function montarDossie(
  snapshotId: string,
  ctx: { kind: string; refDate: string; degraded: Record<string, string>;
         periodo?: { de: string; ate: string }; todosObsoletos?: number },
): Promise<string> {
  const jira = await q<any>(
    `SELECT * FROM bom_dia.jira_issues WHERE snapshot_id=$1
      ORDER BY (origem='assigned') DESC, updated_at DESC NULLS LAST`, [snapshotId]);
  const gitlab = await q<any>(
    `SELECT * FROM bom_dia.gitlab_items WHERE snapshot_id=$1
      ORDER BY (kind='todo') DESC, updated_at DESC NULLS LAST`, [snapshotId]);
  const deltas = await q<any>(
    `SELECT * FROM bom_dia.deltas WHERE snapshot_id=$1 ORDER BY source, change`, [snapshotId]);
  const grafana = await q<any>(
    `SELECT * FROM bom_dia.env_health WHERE snapshot_id=$1 ORDER BY severity, cluster`, [snapshotId]);

  const refsComDelta = new Set(deltas.map((d: any) => d.ref));
  const partes: string[] = [];

  partes.push(`# Dossiê ${ctx.kind} — ${ctx.refDate}`);

  if (Object.keys(ctx.degraded).length) {
    partes.push(
      `\n## ATENÇÃO — coleta degradada\n` +
      Object.entries(ctx.degraded).map(([fonte, motivo]) => `- ${fonte}: ${motivo}`).join("\n") +
      `\nMencione isso no resumo: o briefing de hoje NÃO enxerga essas fontes.`,
    );
  }

  partes.push(
    `\n## O que mudou desde o último briefing (${deltas.length} mudanças)\n` +
    (deltas.length
      ? deltas.map(linhaDelta).join("\n")
      : "Nenhuma mudança registrada. Ou o dia foi parado, ou este é o primeiro briefing."),
  );

  // Itens com mudança vêm inteiros; o resto é truncado. Sem esse corte, uma fila
  // de 120 chamados estáveis afogaria os 5 que mudaram.
  const jiraComMudanca = jira.filter((j: any) => refsComDelta.has(j.key));
  const jiraEstavel = jira.filter((j: any) => !refsComDelta.has(j.key));
  partes.push(
    `\n## Jira — ${jira.length} chamados (${jiraComMudanca.length} com mudança)\n` +
    `### Com mudança desde ontem\n` +
    (jiraComMudanca.length ? jiraComMudanca.map(linhaJira).join("\n") : "(nenhum)") +
    `\n\n### Sem mudança (contexto de fundo)\n` +
    (jiraEstavel.slice(0, MAX_ITENS_SEM_MUDANCA).map(linhaJira).join("\n") || "(nenhum)") +
    (jiraEstavel.length > MAX_ITENS_SEM_MUDANCA
      ? `\n... e mais ${jiraEstavel.length - MAX_ITENS_SEM_MUDANCA} chamados sem mudança (use detalhe_jira se precisar).`
      : ""),
  );

  const glRefs = (g: any) => (g.kind === "todo" ? `todo:${g.ext_id}` : `${g.project_path}!${g.ext_id.split("!")[1]}`);
  const glComMudanca = gitlab.filter((g: any) => refsComDelta.has(glRefs(g)));
  const glEstavel = gitlab.filter((g: any) => !refsComDelta.has(glRefs(g)));
  partes.push(
    `\n## GitLab — ${gitlab.length} itens (${glComMudanca.length} com mudança)\n` +
    `Os "todo" são a classificação do próprio GitLab do motivo pelo qual o item é seu.\n` +
    (ctx.todosObsoletos
      ? `Nota: ${ctx.todosObsoletos} todos foram descartados por apontarem para MR/issue já ` +
        `mergeado ou fechado (o GitLab 13.9 não resolve o todo no merge). Eles NÃO estão na ` +
        `lista abaixo e não são ação pendente.\n`
      : "") +
    `\n` +
    `### Com mudança desde ontem\n` +
    (glComMudanca.length ? glComMudanca.map(linhaGitlab).join("\n") : "(nenhum)") +
    `\n\n### Sem mudança\n` +
    (glEstavel.slice(0, MAX_ITENS_SEM_MUDANCA).map(linhaGitlab).join("\n") || "(nenhum)"),
  );

  if (grafana.length) {
    partes.push(
      `\n## Saúde dos ambientes\n` +
      grafana.map((m: any) => `- [${m.severity}] ${m.cluster}/${m.target} ${m.metric}=${m.value ?? "sem dado"}`).join("\n"),
    );
  }

  if (ctx.periodo) {
    partes.push(
      `\n## Período do relatório\nSemana de ${ctx.periodo.de} a ${ctx.periodo.ate}. ` +
      `Use a ferramenta serie_da_semana para levantar o que mudou em cada dia.`,
    );
  }

  return partes.join("\n");
}
