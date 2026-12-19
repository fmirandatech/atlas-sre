/**
 * Coleta determinística das frentes do operador (sem LLM; núcleo desde 17/12/2026, porte do pacote legado):
 *  - chamados: a JQL de frentes do pacote, pela API do sistema de chamados, com os comentários,
 *    para saber com quem está a bola (as regras do pacote, chamados.bola);
 *  - GitLab: MRs abertos do último snapshot do briefing;
 *  - diário: sessões dos últimos 21 dias (título, chamados, pendências, retomar).
 * Só leitura em tudo.
 */
import { readdirSync, readFileSync, existsSync, statSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { q } from "../../db/client.ts";
import { bolaDoChamado, diasDesde, type Bola, type Comentario } from "../chamados/bola.ts";
import type { JiraApi } from "../chamados/jira-api.ts";
import type { MapaChamados } from "../chamados/mapeamento.ts";
import type { MapaFrentes } from "../briefing/mapa.ts";

/** O que a coleta das frentes precisa: a API e o mapa de chamados, o mapa das frentes e a pasta de sessões do diário. */
export interface CtxFrentes { api: JiraApi; chamados: MapaChamados; mapa: MapaFrentes; sessoes: string | null; prefixos: string[] }

export interface MrBola {
  papel: string; reviewers: string[]; approved: boolean | null; has_conflicts: boolean | null;
  pipeline_status: string | null; last_note_autor: string | null; updated_at: string; action_name: string | null;
  draft?: boolean;
}

/** Com quem está a bola de um MR (porte do legado). */
export function bolaDoMr(m: MrBola, eu: string, euGitlab: string[]): Bola {
  const souEu = (n: string | null) => !!n && (n === eu || euGitlab.includes(n));
  if (m.has_conflicts) return { com: "comigo", quem: null, motivo: "MR com conflito", desde: m.updated_at };
  if (m.pipeline_status === "failed") return { com: "comigo", quem: null, motivo: "pipeline do MR falhou", desde: m.updated_at };
  if (!m.papel.includes("autor") || m.action_name === "review_requested") {
    return { com: "comigo", quem: null, motivo: "pediram meu review", desde: m.updated_at };
  }
  if (m.last_note_autor && !souEu(m.last_note_autor)) {
    return { com: "comigo", quem: null, motivo: `${m.last_note_autor} comentou no MR`, desde: m.updated_at };
  }
  if (m.approved) return { com: "comigo", quem: null, motivo: "MR aprovado, falta mergear", desde: m.updated_at };
  if (m.draft) return { com: "comigo", quem: null, motivo: "MR meu em rascunho", desde: m.updated_at };
  const revs = m.reviewers.filter((r) => !souEu(r));
  // Sem revisor designado quem mergeia sou eu (maintainer): não é cobrança de ninguém.
  if (!revs.length) return { com: "comigo", quem: null, motivo: "MR meu aberto, sem revisor: mergear ou designar", desde: m.updated_at };
  return { com: "outro", quem: revs.join(", "), motivo: "aguardando review", desde: m.updated_at };
}

/** Chaves de chamado citadas num texto (título de MR, nome de branch, título de sessão), pelos prefixos do pacote. */
export function chavesJira(texto: string, prefixos: string[]): string[] {
  if (!prefixos.length) return [];
  const re = new RegExp(`\\b(${prefixos.map((p) => p.replace(/[^A-Z0-9]/g, "")).join("|")})-\\d+\\b`, "g");
  return [...new Set([...String(texto).toUpperCase().matchAll(re)].map((m) => m[0]))];
}

export interface Item {
  tipo: "jira" | "mr"; ref: string; titulo: string; url: string; status: string;
  bola: Bola; dias: number; detalhe: Record<string, unknown>;
}
export interface Sessao { arquivo: string; titulo: string; inicio: string; chamados: string[]; pendente: string | null; retomar: string | null }
export interface Frente {
  id: string; titulo: string; principal: Item | null; mrs: Item[]; sessoes: Sessao[];
  bola: Bola; dias: number;
}
export interface Cobranca { id: string; frente: string; ref: string; titulo: string; url: string; quem: string; dias: number; motivo: string; canal: "jira" | "gitlab" }

export function adfTexto(node: any, acc: string[] = []): string {
  if (!node || typeof node !== "object") return acc.join("");
  if (node.type === "text") acc.push(node.text ?? "");
  if (node.type === "mention") acc.push(node.attrs?.text ?? "");
  if (node.type === "paragraph" || node.type === "hardBreak") acc.push("\n");
  for (const c of node.content ?? []) adfTexto(c, acc);
  return acc.join("");
}

async function jira(ctx: CtxFrentes, path: string, params: Record<string, string> = {}): Promise<any> {
  const qs = new URLSearchParams(params).toString();
  const r = await ctx.api("GET", qs ? `${path}?${qs}` : path);
  if (r === null) throw new Error(`Jira 404 em ${path}`);
  return r;
}

export async function quemSouEu(ctx: CtxFrentes): Promise<string> {
  return (await jira(ctx, "/rest/api/3/myself")).displayName as string;
}

async function chamados(ctx: CtxFrentes, eu: string): Promise<Item[]> {
  const out: Item[] = [];
  const vistos = new Set<string>();
  let token: string | undefined;
  do {
    const d = await jira(ctx, "/rest/api/3/search/jql", {
      jql: ctx.mapa.jql, maxResults: "100",
      fields: "summary,status,assignee,reporter,updated,labels,issuetype,customfield_10001,comment",
      ...(token ? { nextPageToken: token } : {}),
    });
    for (const i of d.issues ?? []) {
      const f = i.fields;
      const comentarios: Comentario[] = (f.comment?.comments ?? []).map((c: any) => ({
        autor: c.author?.displayName ?? "?", em: c.created, texto: adfTexto(c.body).slice(0, 600),
      }));
      const base = {
        status: f.status?.name ?? "", assignee: f.assignee?.displayName ?? null, reporter: f.reporter?.displayName ?? null,
        labels: f.labels ?? [], team: f.customfield_10001?.name ?? null, updated: f.updated, comentarios,
      };
      const bola = bolaDoChamado(base, eu, ctx.chamados.bola);
      out.push({
        tipo: "jira", ref: i.key, titulo: f.summary, url: ctx.chamados.url.replace("{chave}", i.key), status: base.status, bola,
        dias: diasDesde(bola.desde),
        detalhe: {
          tipo: f.issuetype?.name, responsavel: base.assignee, requisitante: base.reporter, time: base.team,
          labels: base.labels, ultimo_comentario: comentarios.at(-1) ?? null,
        },
      });
    }
    token = d.isLast === false || d.nextPageToken ? d.nextPageToken : undefined;
    if (token && vistos.has(token)) token = undefined;   // token repetido: a paginação não anda
    if (token) vistos.add(token);
    if (!(d.issues ?? []).length) token = undefined;
  } while (token && out.length < 300);
  out.splice(300);
  return out;
}

async function mrs(ctx: CtxFrentes, eu: string): Promise<Item[]> {
  const rows = await q<any>(
    `SELECT ext_id, title, url, papel, author, reviewers, approved, has_conflicts, pipeline_status, action_name,
            last_note->>'author' AS last_note_autor, updated_at::text, raw->>'source_branch' AS branch, project_path
       FROM bom_dia.gitlab_items
      WHERE kind='mr' AND coalesce(state,'opened')='opened'
        AND snapshot_id=(SELECT max(id) FROM bom_dia.snapshots WHERE kind='daily' AND status IN ('ok','partial'))`);
  return rows.map((m) => {
    const bola = bolaDoMr({
      papel: m.papel ?? "", reviewers: m.reviewers ?? [], approved: m.approved, has_conflicts: m.has_conflicts,
      pipeline_status: m.pipeline_status, last_note_autor: m.last_note_autor, updated_at: m.updated_at,
      action_name: m.action_name, draft: /^draft:/i.test(m.title ?? ""),
    }, eu, ctx.mapa.usuarios_gitlab);
    return {
      tipo: "mr" as const, ref: `${m.project_path}!${String(m.ext_id).split("!").pop()}`, titulo: m.title, url: m.url, status: m.papel,
      bola, dias: diasDesde(bola.desde), detalhe: { branch: m.branch, papel: m.papel, pipeline: m.pipeline_status, conflito: m.has_conflicts },
    };
  });
}

/** Sessões dos últimos `dias` dias: frontmatter + a pendência do resumo. */
export function lerSessoes(SESSOES: string | null, prefixos: string[], dias = 21, agora = new Date()): Sessao[] {
  if (!SESSOES || !existsSync(SESSOES) || lstatSync(SESSOES).isSymbolicLink()) return [];
  const out: Sessao[] = [];
  for (const a of readdirSync(SESSOES)) {
    if (!a.endsWith(".md")) continue;
    const p = join(SESSOES, a);
    try { const st = lstatSync(p); if (st.isSymbolicLink() || !st.isFile()) continue; } catch { continue; }
    if (diasDesde(statSync(p).mtime.toISOString(), agora) > dias) continue;
    const txt = readFileSync(p, "utf8");
    const fm = (k: string) => txt.match(new RegExp(`^${k}:[ \\t]*(.*)$`, "m"))?.[1]?.trim() ?? "";
    const titulo = fm("titulo");
    if (!titulo) continue;   // sessão sem título = vazia ou em andamento sem assunto
    const resumo = txt.split(/^## Resumo\s*$/m)[1]?.split(/^## /m)[0] ?? "";
    const pend = resumo.match(/Pendente[^:\n]*:\s*([\s\S]*?)(?:\n\n|$)/i)?.[1]?.replace(/\s+/g, " ").trim() ?? null;
    out.push({
      arquivo: a, titulo, inicio: fm("inicio"), retomar: fm("retomar") || null,
      chamados: [...new Set([...chavesJira(fm("chamados"), prefixos), ...chavesJira(titulo, prefixos)])],
      pendente: pend && !/^nada\b/i.test(pend) ? pend.slice(0, 500) : null,
    });
  }
  return out.sort((a, b) => b.inicio.localeCompare(a.inicio));
}

/** Junta chamados, MRs e sessões em frentes. A bola da frente é a do item mais urgente. */
export function montarFrentes(js: Item[], ms: Item[], ss: Sessao[], prefixos: string[]): Frente[] {
  const frentes = new Map<string, Frente>();
  const nova = (id: string, titulo: string, principal: Item | null): Frente =>
    ({ id, titulo, principal, mrs: [], sessoes: [], bola: principal?.bola ?? { com: "comigo", quem: null, motivo: "", desde: new Date().toISOString() }, dias: principal?.dias ?? 0 });

  for (const j of js) frentes.set(j.ref, nova(j.ref, j.titulo, j));
  for (const m of ms) {
    const ch = chavesJira(`${m.titulo} ${m.detalhe.branch ?? ""}`, prefixos).find((k) => frentes.has(k));
    if (ch) frentes.get(ch)!.mrs.push(m);
    else frentes.set(m.ref, nova(m.ref, m.titulo, m));
  }
  for (const s of ss) {
    const ch = s.chamados.find((k) => frentes.has(k));
    if (ch) frentes.get(ch)!.sessoes.push(s);
    else if (s.pendente) {
      const id = `sessao:${s.arquivo}`;
      const f = nova(id, s.titulo, null);
      f.sessoes.push(s);
      f.bola = { com: "comigo", quem: null, motivo: "pendência anotada na sessão", desde: s.inicio.replace(" ", "T") + ":00-03:00" };
      f.dias = diasDesde(f.bola.desde);
      frentes.set(id, f);
    }
  }
  // MR quebrado dentro da frente puxa a bola para mim, mesmo que o chamado espere outro.
  for (const f of frentes.values()) {
    const urgente = f.mrs.find((m) => m.bola.com === "comigo" && /conflito|falhou|pediram/.test(m.bola.motivo));
    if (urgente && f.bola.com === "outro") { f.bola = urgente.bola; f.dias = urgente.dias; }
  }
  return [...frentes.values()];
}

/** Cobranças: bola com outra pessoa ou time há pelo menos `minDias`. */
export function cobrancas(fs: Frente[], minDias: number): Cobranca[] {
  const out: Cobranca[] = [];
  for (const f of fs) {
    for (const it of [f.principal, ...f.mrs].filter(Boolean) as Item[]) {
      if (it.bola.com !== "outro" || it.dias < minDias || !it.bola.quem) continue;
      // Tarefa atribuída a outro sem conversa é backlog, não resposta devida a mim.
      if (it.bola.motivo === "atribuído a outra pessoa") continue;
      out.push({ id: `c:${it.ref}`, frente: f.id, ref: it.ref, titulo: it.titulo, url: it.url, quem: it.bola.quem,
        dias: Math.floor(it.dias), motivo: it.bola.motivo, canal: it.tipo === "mr" ? "gitlab" : "jira" });
    }
  }
  return out.sort((a, b) => b.dias - a.dias);
}

export async function coletar(ctx: CtxFrentes, minDias: number) {
  const eu = await quemSouEu(ctx);
  const [js, ms] = await Promise.all([chamados(ctx, eu), mrs(ctx, eu)]);
  const ss = lerSessoes(ctx.sessoes, ctx.prefixos);
  const fs = montarFrentes(js, ms, ss, ctx.prefixos);
  return { eu, frentes: fs, cobrancas: cobrancas(fs, minDias), contagem: { chamados: js.length, mrs: ms.length, sessoes: ss.length } };
}
