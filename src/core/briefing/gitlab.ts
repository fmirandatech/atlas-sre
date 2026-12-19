/**
 * Coletor do GitLab do pacote (o provedor da esteira). Porte do legado (17/12/2026), escrito para um 13.9 CE.
 *
 * Pegadinhas desta instalação que este arquivo respeita:
 *  - API em HTTP puro, não HTTPS.
 *  - Paginação manual pelo header `x-next-page`. O `--paginate` do glab concatena
 *    arrays JSON no mesmo stream e é inutilizável — aqui falamos
 *    REST direto, mas a disciplina é a mesma.
 *  - Approvals é feature EE: no CE 13.9 o endpoint não existe. "Aprovada" é
 *    derivada do /todos e do estado do MR, nunca de /approvals.
 *  - O token vem do provedor da esteira declarado pelo pacote.
 *
 * /todos é a fonte primária de "precisa da minha ação": o próprio GitLab já
 * classifica o motivo (assigned, mentioned, review_requested, build_failed,
 * directly_addressed, marked). Reconstruir essa heurística do zero daria um
 * resultado pior.
 */
import type { ProvedorDef } from "../esteira/tipos.ts";

/** O que a coleta do GitLab precisa: o provedor da esteira e o teto de MRs detalhados. */
export interface CtxGitlab { provedor: ProvedorDef; maxDetalhe: number }

export type GitlabItem = {
  kind: "todo" | "mr";
  ext_id: string;
  project_path: string | null;
  title: string | null;
  state: string | null;
  action_name: string | null;
  /** Estado do MR/issue apontado pelo todo — não confundir com o estado do todo. */
  target_state: string | null;
  papel: string | null;
  author: string | null;
  assignee: string | null;
  reviewers: string[];
  approved: boolean | null;
  has_conflicts: boolean | null;
  pipeline_status: string | null;
  notes_count: number | null;
  last_note: { id: string; author: string | null; ts: string | null; snippet: string } | null;
  created_at: string | null;
  updated_at: string | null;
  url: string | null;
  raw: unknown;
};

export type GitlabResult = {
  ok: boolean;
  reason?: string;
  userId?: number;
  items: GitlabItem[];
  /** Todos descartados por apontarem para MR/issue já fechado (ver filtro abaixo). */
  todosObsoletos: number;
  /** Eventos da semana — usados só pelo relatório de sexta. */
  events?: any[];
};

async function glGet(ctx: CtxGitlab, path: string, params: Record<string, string> = {}): Promise<{ body: any; nextPage: string | null }> {
  const url = new URL(ctx.provedor.api.replace(/\/+$/, "") + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { "PRIVATE-TOKEN": ctx.provedor.token(), Accept: "application/json" },
    signal: AbortSignal.timeout(30_000), redirect: "error",
  });
  if (!res.ok) throw new Error(`GitLab ${path} -> HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { body: await res.json(), nextPage: res.headers.get("x-next-page") || null };
}

/** Segue o x-next-page até acabar ou bater o teto de páginas. */
async function glGetAll(ctx: CtxGitlab, path: string, params: Record<string, string> = {}, maxPages = 10): Promise<any[]> {
  const out: any[] = [];
  let page = "1";
  for (let i = 0; i < maxPages; i++) {
    const { body, nextPage } = await glGet(ctx, path, { ...params, per_page: "100", page });
    if (!Array.isArray(body)) break;
    out.push(...body);
    if (!nextPage) break;
    page = nextPage;
  }
  return out;
}

function mapTodo(t: any): GitlabItem {
  return {
    kind: "todo",
    ext_id: String(t.id),
    project_path: t.project?.path_with_namespace ?? null,
    title: t.target?.title ?? t.body ?? null,
    state: t.state ?? null,
    action_name: t.action_name ?? null,
    target_state: t.target?.state ?? null,
    papel: t.target_type ?? null,
    author: t.author?.name ?? null,
    assignee: t.target?.assignee?.name ?? null,
    reviewers: (t.target?.reviewers ?? []).map((r: any) => r.name),
    approved: null,
    has_conflicts: null,
    pipeline_status: null,
    notes_count: null,
    last_note: null,
    created_at: t.created_at ?? null,
    updated_at: t.updated_at ?? t.created_at ?? null,
    url: t.target_url ?? null,
    raw: t,
  };
}

/**
 * Um todo só é ação pendente se o objeto que ele aponta ainda estiver aberto.
 *
 * O GitLab 13.9 NÃO resolve o todo quando o MR é mergeado: ele fica `pending`
 * para sempre. Olhando só o estado do TODO, um MR mergeado há semanas continua
 * aparecendo como "review pedida, aguardando você" — foi o que aconteceu com o
 * um MR de IaC, e 14 dos 17 todos estavam nesse estado. O estado do
 * todo não diz nada sobre o objeto; o do alvo, sim.
 *
 * Alvo sem estado (tipos que não expõem `state`) passa: na dúvida, mostrar.
 */
export function todoAindaAcionavel(item: GitlabItem): boolean {
  return item.target_state === null || item.target_state === "opened";
}

function mapMr(mr: any, papel: string): GitlabItem {
  return {
    kind: "mr",
    ext_id: `${mr.project_id}!${mr.iid}`,
    project_path: mr.references?.full?.split("!")[0] ?? mr.web_url?.split("/-/merge_requests")[0] ?? null,
    title: mr.title ?? null,
    state: mr.state ?? null,
    action_name: null,
    target_state: mr.state ?? null,
    papel,
    author: mr.author?.name ?? null,
    assignee: mr.assignee?.name ?? null,
    reviewers: (mr.reviewers ?? []).map((r: any) => r.name),
    approved: null,
    // has_conflicts só vem preenchido depois que o GitLab calcula o merge status;
    // `cannot_be_merged` é o sinal confiável nesta versão.
    has_conflicts: mr.has_conflicts ?? (mr.merge_status === "cannot_be_merged" ? true : null),
    pipeline_status: mr.pipeline?.status ?? mr.head_pipeline?.status ?? null,
    notes_count: mr.user_notes_count ?? null,
    last_note: null,
    created_at: mr.created_at ?? null,
    updated_at: mr.updated_at ?? null,
    url: mr.web_url ?? null,
    raw: mr,
  };
}

/** Último comentário humano da MR (ignora as notas de sistema, que são ruído). */
async function enrichNotes(ctx: CtxGitlab, items: GitlabItem[], sinceIso: string | null): Promise<void> {
  const mrs = items
    .filter((i) => i.kind === "mr")
    .filter((i) => !sinceIso || (i.updated_at ?? "") > sinceIso)
    .slice(0, ctx.maxDetalhe);

  for (const mr of mrs) {
    const [projectId, iid] = mr.ext_id.split("!");
    try {
      const { body } = await glGet(ctx, `/projects/${projectId}/merge_requests/${iid}/notes`, {
        sort: "desc",
        order_by: "updated_at",
        per_page: "20",
      });
      const notes: any[] = Array.isArray(body) ? body.filter((n) => !n.system) : [];
      // A listagem de MRs não traz user_notes_count nesta versão; o que contamos
      // aqui é o número real de comentários humanos.
      mr.notes_count = notes.length;
      const last = notes[0];
      if (last) {
        mr.last_note = {
          id: String(last.id),
          author: last.author?.name ?? null,
          ts: last.updated_at ?? last.created_at ?? null,
          snippet: String(last.body ?? "").trim().slice(0, 400),
        };
      }
      // Sem API de approvals no CE, "aprovada" é inferida das notas de sistema
      // que o próprio GitLab escreve ao aprovar/desaprovar.
      const sistema: any[] = Array.isArray(body) ? body.filter((n) => n.system) : [];
      const ultimaAprovacao = sistema.find((n) => /^(approved|unapproved) this merge request$/i.test(String(n.body ?? "")));
      if (ultimaAprovacao) mr.approved = /^approved/i.test(String(ultimaAprovacao.body));
    } catch {
      // MR sem permissão de leitura de notas não derruba a coleta.
    }
  }
}

export async function collectGitlab(ctx: CtxGitlab, sinceIso: string | null, opts: { events?: boolean } = {}): Promise<GitlabResult> {
  if (!ctx.provedor.token()) {
    return { ok: false, reason: `token do GitLab ausente (provedor ${ctx.provedor.id})`, items: [], todosObsoletos: 0 };
  }
  try {
    const { body: user } = await glGet(ctx, "/user");
    const userId: number = user.id;

    const [todos, assigned, reviewing, authored] = await Promise.all([
      glGetAll(ctx, "/todos", { state: "pending" }),
      glGetAll(ctx, "/merge_requests", { scope: "assigned_to_me", state: "opened" }),
      glGetAll(ctx, "/merge_requests", { reviewer_id: String(userId), state: "opened", scope: "all" }),
      glGetAll(ctx, "/merge_requests", { author_id: String(userId), state: "opened", scope: "all" }),
    ]);

    // Um MR pode chegar por três caminhos; o papel mais forte vence, porque é ele
    // que decide se a bola está com você (revisar) ou com os outros (seu MR).
    const porRef = new Map<string, GitlabItem>();
    for (const [lista, papel] of [[authored, "autor"], [assigned, "assignee"], [reviewing, "reviewer"]] as const) {
      for (const mr of lista) {
        const item = mapMr(mr, papel);
        const existente = porRef.get(item.ext_id);
        porRef.set(item.ext_id, existente ? { ...item, papel: `${existente.papel}+${papel}` } : item);
      }
    }

    const todosMapeados = todos.map(mapTodo);
    const todosAtivos = todosMapeados.filter(todoAindaAcionavel);
    const todosObsoletos = todosMapeados.length - todosAtivos.length;

    const items = [...todosAtivos, ...porRef.values()];
    await enrichNotes(ctx, items, sinceIso);

    let events: any[] | undefined;
    if (opts.events) {
      const desde = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
      events = await glGetAll(ctx, `/users/${userId}/events`, { after: desde }, 5);
    }

    return { ok: true, userId, items, todosObsoletos, events };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err), items: [], todosObsoletos: 0 };
  }
}
