/**
 * Coletor do Jira. Determinístico de propósito: as mesmas JQLs, os mesmos campos,
 * todo dia — é isso que faz o diff do dia seguinte significar "mudou" em vez de
 * "hoje o agente resolveu olhar outra coisa".
 *
 * Pegadinhas do Jira Cloud que este arquivo respeita:
 *  - /rest/api/2/search foi descontinuada (HTTP 410). Busca é /rest/api/3/search/jql,
 *    paginada por `nextPageToken` (não por startAt).
 *  - A autenticação é a da API do pacote (chamados.api).
 *  - Descrições e comentários vêm em ADF (documento estruturado), não em texto —
 *    daí o adfToText/adfMentionsMe abaixo em vez de um regex no corpo.
 *  - O tipo de link de bloqueio chama "Bloqueio" e a direção é em PT-BR
 *    ("Bloqueado por"); confirmado em /rest/api/3/issueLinkType.
 */
import type { JiraApi } from "../chamados/jira-api.ts";
import type { MapaBriefing } from "./mapa.ts";

/** O que a coleta do Jira precisa: a API do pacote (chamados.api), o mapa e o link de um chamado. */
export interface CtxJira { api: JiraApi; mapa: MapaBriefing; url: (chave: string) => string }

const BLOCK_LINK_TYPE = "Bloqueio";

export type JiraIssue = {
  key: string;
  origem: "assigned" | "watcher" | "mentioned";
  summary: string | null;
  status: string | null;
  status_category: string | null;
  priority: string | null;
  project: string | null;
  issuetype: string | null;
  assignee: string | null;
  reporter: string | null;
  labels: string[];
  epic_key: string | null;
  blocked_by: { key: string; status: string | null; category: string | null }[];
  created_at: string | null;
  updated_at: string | null;
  last_comment: { id: string; author: string | null; ts: string | null; snippet: string } | null;
  mentioned_me: boolean;
  url: string;
  raw: unknown;
};

export type JiraResult = {
  ok: boolean;
  reason?: string;
  accountId?: string;
  issues: JiraIssue[];
};

const FIELDS = [
  "summary", "status", "priority", "project", "issuetype", "assignee",
  "reporter", "labels", "updated", "created", "issuelinks", "parent",
].join(",");

async function jiraGet(ctx: CtxJira, path: string, params: Record<string, string> = {}): Promise<any> {
  const qs = new URLSearchParams(params).toString();
  const r = await ctx.api("GET", qs ? `${path}?${qs}` : path);
  if (r === null) throw new Error(`Jira ${path} -> HTTP 404`);
  return r;
}

/** Achata um documento ADF em texto legível (o suficiente para um snippet). */
function adfToText(node: any, acc: string[] = []): string {
  if (!node || typeof node !== "object") return acc.join("");
  if (node.type === "text" && typeof node.text === "string") acc.push(node.text);
  if (node.type === "mention" && node.attrs?.text) acc.push(node.attrs.text);
  if (node.type === "hardBreak" || node.type === "paragraph") acc.push(" ");
  for (const child of node.content ?? []) adfToText(child, acc);
  return acc.join("");
}

/**
 * Procura um nó ADF de menção ao accountId. É a única forma confiável de saber
 * "me mencionaram": a JQL do Jira não tem operador de menção.
 */
function adfMentionsMe(node: any, accountId: string): boolean {
  if (!node || typeof node !== "object") return false;
  if (node.type === "mention" && node.attrs?.id === accountId) return true;
  return (node.content ?? []).some((c: any) => adfMentionsMe(c, accountId));
}

/** Busca por JQL, seguindo o nextPageToken até o teto configurado. */
async function searchJql(ctx: CtxJira, jql: string, max: number): Promise<any[]> {
  const issues: any[] = [];
  let token: string | undefined;
  const vistos = new Set<string>();
  do {
    const page = await jiraGet(ctx, "/rest/api/3/search/jql", {
      jql,
      fields: FIELDS,
      maxResults: String(Math.min(100, max - issues.length)),
      ...(token ? { nextPageToken: token } : {}),
    });
    issues.push(...(page.issues ?? []));
    token = page.isLast === false ? page.nextPageToken : undefined;
    if (token && vistos.has(token)) token = undefined;   // token repetido: a paginação não anda
    if (token) vistos.add(token);
    if (!(page.issues ?? []).length) token = undefined;
  } while (token && issues.length < max);
  issues.splice(max);
  return issues;
}

function mapIssue(ctx: CtxJira, raw: any, origem: JiraIssue["origem"]): JiraIssue {
  const f = raw.fields ?? {};
  // Links de bloqueio na direção "entrando": o outro issue bloqueia este.
  const blocked = (f.issuelinks ?? [])
    .filter((l: any) => l.type?.name === BLOCK_LINK_TYPE && l.inwardIssue)
    .map((l: any) => ({
      key: l.inwardIssue.key,
      status: l.inwardIssue.fields?.status?.name ?? null,
      category: l.inwardIssue.fields?.status?.statusCategory?.name ?? null,
    }));

  return {
    key: raw.key,
    origem,
    summary: f.summary ?? null,
    status: f.status?.name ?? null,
    status_category: f.status?.statusCategory?.name ?? null,
    priority: f.priority?.name ?? null,
    project: f.project?.key ?? null,
    issuetype: f.issuetype?.name ?? null,
    assignee: f.assignee?.displayName ?? null,
    reporter: f.reporter?.displayName ?? null,
    labels: f.labels ?? [],
    epic_key: f.parent?.key ?? null,
    blocked_by: blocked,
    created_at: f.created ?? null,
    updated_at: f.updated ?? null,
    last_comment: null,
    mentioned_me: false,
    url: ctx.url(raw.key),
    raw,
  };
}

/**
 * Enriquece com o último comentário e a marca de menção. É uma chamada por issue,
 * então só roda para os que mudaram depois de `sinceIso` — sem esse corte, uma
 * fila de 120 chamados viraria 120 requisições toda manhã para reler o que já
 * estava lido.
 */
async function enrichComments(ctx: CtxJira, issues: JiraIssue[], accountId: string, sinceIso: string | null): Promise<void> {
  const alvo = issues.filter((i) => !sinceIso || (i.updated_at ?? "") > sinceIso);
  for (const issue of alvo) {
    try {
      const data = await jiraGet(ctx, `/rest/api/3/issue/${issue.key}/comment`, {
        orderBy: "-created",
        maxResults: String(ctx.mapa.jira.comentarios),
      });
      const comments: any[] = data.comments ?? [];
      // orderBy=-created não é respeitado por todas as instâncias; ordenar aqui.
      comments.sort((a, b) => String(b.created).localeCompare(String(a.created)));
      const last = comments[0];
      if (last) {
        issue.last_comment = {
          id: String(last.id),
          author: last.author?.displayName ?? null,
          ts: last.created ?? null,
          snippet: adfToText(last.body).trim().slice(0, 400),
        };
      }
      issue.mentioned_me = comments.some((c) => adfMentionsMe(c.body, accountId));
    } catch {
      // Um comentário inacessível não pode derrubar o briefing inteiro; o issue
      // entra sem enriquecimento e o resto da coleta segue.
    }
  }
}

/**
 * @param sinceIso timestamp do snapshot anterior; limita o fetch de comentários
 *                 ao que mudou desde então. `null` = varre tudo (primeiro run).
 */
export async function collectJira(ctx: CtxJira, sinceIso: string | null): Promise<JiraResult> {
  try {
    const me = await jiraGet(ctx, "/rest/api/3/myself");
    const accountId: string = me.accountId;

    const [assigned, watching] = await Promise.all([
      searchJql(ctx, ctx.mapa.jira.atribuidos, ctx.mapa.jira.maximo),
      searchJql(ctx, ctx.mapa.jira.seguindo, ctx.mapa.jira.maximo),
    ]);

    const issues = [
      ...assigned.map((r) => mapIssue(ctx, r, "assigned")),
      // Um issue que já veio como `assigned` não se repete como `watcher`: seria
      // a mesma linha duas vezes no briefing.
      ...watching
        .filter((r) => !assigned.some((a) => a.key === r.key))
        .map((r) => mapIssue(ctx, r, "watcher")),
    ];

    await enrichComments(ctx, issues, accountId, sinceIso);

    // Quem me mencionou e não é meu vira origem própria: é o sinal de
    // "alguém está esperando resposta minha" que não aparece em nenhuma JQL.
    for (const i of issues) {
      if (i.mentioned_me && i.origem === "watcher") i.origem = "mentioned";
    }

    return { ok: true, accountId, issues };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err), issues: [] };
  }
}
