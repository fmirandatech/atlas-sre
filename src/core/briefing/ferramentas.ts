/**
 * Ferramentas in-process do agente. Todas são READ-ONLY por construção: leem o
 * Postgres do Atlas ou fazem GET no Jira. Não existe nenhum caminho de escrita —
 * o agente é literalmente incapaz de alterar um chamado ou uma MR.
 *
 * Servem para APROFUNDAR sobre o dossiê que já foi entregue no prompt: ler o
 * comentário inteiro que só apareceu como snippet, ver como um item se comportou
 * nas semanas anteriores, reler o briefing de ontem. É por isso que a memória de
 * 1 ano tem valor: ela fica ao alcance do agente, não só do painel.
 */
import { z } from "zod";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { q } from "../../db/client.ts";
import type { JiraApi } from "../chamados/jira-api.ts";

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});
const erro = (msg: string) => ({
  content: [{ type: "text" as const, text: msg }],
  isError: true,
});

/** Achata ADF em texto — mesma ideia do coletor, aqui para o corpo completo. */
function adfToText(node: any, acc: string[] = []): string {
  if (!node || typeof node !== "object") return acc.join("");
  if (node.type === "text" && typeof node.text === "string") acc.push(node.text);
  if (node.type === "mention" && node.attrs?.text) acc.push(node.attrs.text);
  if (node.type === "paragraph" || node.type === "hardBreak") acc.push("\n");
  for (const child of node.content ?? []) adfToText(child, acc);
  return acc.join("");
}

export function buildTools(snapshotId: string, api: JiraApi | null) {
  const detalheJira = tool(
    "detalhe_jira",
    "Detalhe completo de um chamado do Jira coletado neste snapshot: todos os campos, bloqueadores e os comentários recentes com o texto inteiro (o dossiê traz só um trecho).",
    { key: z.string().describe("Chave do chamado, ex.: EXEMPLO-123") },
    async ({ key }) => {
      const [row] = await q<any>(
        `SELECT key,origem,summary,status,status_category,priority,project,issuetype,assignee,
                reporter,labels,epic_key,blocked_by,created_at,updated_at,url,raw
           FROM bom_dia.jira_issues WHERE snapshot_id=$1 AND key=$2 LIMIT 1`,
        [snapshotId, key],
      );
      if (!row) return erro(`${key} não está neste snapshot.`);

      let comentarios: unknown[] = [];
      try {
        const data: any = api ? await api("GET", `/rest/api/3/issue/${encodeURIComponent(key)}/comment?maxResults=10`) : null;
        if (data) {
          comentarios = (data.comments ?? [])
            .sort((a: any, b: any) => String(b.created).localeCompare(String(a.created)))
            .slice(0, 5)
            .map((c: any) => ({
              autor: c.author?.displayName ?? null,
              criado: c.created,
              texto: adfToText(c.body).trim().slice(0, 2000),
            }));
        }
      } catch {
        comentarios = [{ erro: "não foi possível ler os comentários agora (rede/Jira)" }];
      }

      const { raw, ...campos } = row;
      return ok({ ...campos, descricao: adfToText(raw?.fields?.description).slice(0, 2000), comentarios });
    },
    { annotations: { readOnlyHint: true } },
  );

  const detalheGitlab = tool(
    "detalhe_gitlab",
    "Detalhe de um item do GitLab coletado neste snapshot (MR ou todo), incluindo o último comentário completo e o estado de pipeline/conflito.",
    { ref: z.string().describe("ext_id do item, ex.: 1!1 para MR, ou o id do todo") },
    async ({ ref }) => {
      const [row] = await q<any>(
        `SELECT kind,ext_id,project_path,title,state,action_name,papel,author,assignee,reviewers,
                approved,has_conflicts,pipeline_status,notes_count,last_note,created_at,updated_at,url,raw
           FROM bom_dia.gitlab_items WHERE snapshot_id=$1 AND ext_id=$2 LIMIT 1`,
        [snapshotId, ref],
      );
      if (!row) return erro(`Item ${ref} não está neste snapshot.`);
      const { raw, ...campos } = row;
      return ok({ ...campos, descricao: String(raw?.description ?? "").slice(0, 2000) });
    },
    { annotations: { readOnlyHint: true } },
  );

  const historico = tool(
    "historico_item",
    "Como um item (chave do Jira ou ref do GitLab) apareceu nos briefings anteriores: em que dias esteve na lista, seus status e as mudanças registradas. Use para distinguir um problema novo de um que se arrasta há semanas.",
    {
      ref: z.string().describe("EXEMPLO-123 ou 1!1"),
      dias: z.number().int().min(1).max(365).default(30).describe("Janela em dias"),
    },
    async ({ ref, dias }) => {
      const estados = await q<any>(
        `SELECT s.ref_date::text AS dia, j.status, j.status_category, j.origem
           FROM bom_dia.jira_issues j JOIN bom_dia.snapshots s ON s.id=j.snapshot_id
          WHERE j.key=$1 AND s.ref_date >= current_date - ($2::int * INTERVAL '1 day')
          ORDER BY s.ref_date DESC`,
        [ref, dias],
      );
      const mudancas = await q<any>(
        `SELECT s.ref_date::text AS dia, d.change, d.antes, d.depois
           FROM bom_dia.deltas d JOIN bom_dia.snapshots s ON s.id=d.snapshot_id
          WHERE d.ref=$1 AND s.ref_date >= current_date - ($2::int * INTERVAL '1 day')
          ORDER BY s.ref_date DESC`,
        [ref, dias],
      );
      if (!estados.length && !mudancas.length) {
        return ok({ ref, nota: "sem histórico nesta janela — item novo ou fora do escopo coletado" });
      }
      return ok({ ref, dias_na_lista: estados.length, estados, mudancas });
    },
    { annotations: { readOnlyHint: true } },
  );

  const relatorioAnterior = tool(
    "relatorio_anterior",
    "Texto de um briefing anterior. Use para não repetir o que você já disse ontem e para retomar pendências que ficaram em aberto.",
    {
      kind: z.enum(["daily", "weekly"]).default("daily"),
      n: z.number().int().min(1).max(10).default(1).describe("1 = o mais recente antes deste"),
    },
    async ({ kind, n }) => {
      const rows = await q<any>(
        `SELECT s.ref_date::text AS dia, r.resumo, r.markdown
           FROM bom_dia.reports r JOIN bom_dia.snapshots s ON s.id=r.snapshot_id
          WHERE r.kind=$1 AND s.id <> $2
          ORDER BY s.ref_date DESC LIMIT $3`,
        [kind, snapshotId, n],
      );
      const alvo = rows[n - 1];
      if (!alvo) return ok({ nota: `não há ${n}º briefing ${kind} anterior — histórico ainda curto` });
      return ok({ dia: alvo.dia, resumo: alvo.resumo, markdown: String(alvo.markdown).slice(0, 6000) });
    },
    { annotations: { readOnlyHint: true } },
  );

  const serieSemana = tool(
    "serie_da_semana",
    "Todos os deltas e itens dos briefings diários de um intervalo. É a matéria-prima do relatório semanal: o que efetivamente mudou em cada dia.",
    {
      de: z.string().describe("Data inicial YYYY-MM-DD"),
      ate: z.string().describe("Data final YYYY-MM-DD"),
    },
    async ({ de, ate }) => {
      const deltas = await q<any>(
        `SELECT s.ref_date::text AS dia, d.source, d.ref, d.titulo, d.change, d.url
           FROM bom_dia.deltas d JOIN bom_dia.snapshots s ON s.id=d.snapshot_id
          WHERE s.kind='daily' AND s.ref_date BETWEEN $1 AND $2
          ORDER BY s.ref_date, d.source`,
        [de, ate],
      );
      const itens = await q<any>(
        `SELECT s.ref_date::text AS dia, i.source, i.ref, i.titulo, i.prioridade, i.categoria
           FROM bom_dia.items i JOIN bom_dia.snapshots s ON s.id=i.snapshot_id
          WHERE s.kind='daily' AND s.ref_date BETWEEN $1 AND $2
          ORDER BY s.ref_date, i.ordem`,
        [de, ate],
      );
      return ok({ periodo: { de, ate }, total_deltas: deltas.length, deltas, itens });
    },
    { annotations: { readOnlyHint: true } },
  );

  return createSdkMcpServer({
    name: "bomdia",
    version: "1.0.0",
    tools: [detalheJira, detalheGitlab, historico, relatorioAnterior, serieSemana],
  });
}
