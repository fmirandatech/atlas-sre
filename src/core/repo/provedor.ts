/**
 * O repositório git do pacote, lido pelo GitHub (gh) ou pelo GitLab (glab) da própria máquina (plano 9B).
 * Só leitura. O provedor sai do remoto "origin" da pasta do pacote; as credenciais são as do CLI no
 * ambiente do pacote (o mise dele). As funções de normalização são puras e testadas com JSON de exemplo.
 */
import { execFile, execFileSync } from "node:child_process";

export type Provedor = "github" | "gitlab";
export interface Remoto { provedor: Provedor; host: string; caminho: string; url: string }
export type EstadoCi = "ok" | "falhou" | "rodando" | null;
export interface ItemPr { numero: number; titulo: string; autor: string; url: string; idade_dias: number; ci: EstadoCi; revisores: string[]; rascunho: boolean }
export interface ExecucaoCi { id: number; titulo: string; estado: "ok" | "falhou" | "rodando" | "cancelado" | "outro"; ramo: string; url: string; em: string; duracao_s: number | null }
export interface ItemIssue { numero: number; titulo: string; url: string; responsaveis: string[]; marco: string | null; idade_dias: number; rotulos: string[] }

/** O provedor de uma url de remoto git (https, ssh ou scp). Credencial embutida nunca sai. Desconhecido: null. Pura. */
export function provedorDaUrl(url: string, extras: { gitlab?: string[]; github?: string[] } = {}): Remoto | null {
  const u = (url ?? "").trim();
  if (!u) return null;
  let host = "", caminho = "";
  const scp = u.match(/^[^@/\s]+@([^:/\s]+):(.+)$/);
  if (scp && !u.includes("://")) { host = scp[1]; caminho = scp[2]; }
  else {
    try { const p = new URL(u); host = p.hostname; caminho = p.pathname; } catch { return null; }
  }
  host = host.toLowerCase();
  caminho = caminho.replace(/^\/+/, "").replace(/\.git$/, "").replace(/\/+$/, "");
  if (!host || !caminho.includes("/")) return null;
  const provedor: Provedor | null = extras.gitlab?.includes(host) ? "gitlab" : extras.github?.includes(host) ? "github"
    : /(^|\.)github\.com$/.test(host) || /^github\./.test(host) ? "github"
    : /(^|\.)gitlab\.com$/.test(host) || /^gitlab\./.test(host) ? "gitlab" : null;
  return provedor ? { provedor, host, caminho, url: `https://${host}/${caminho}` } : null;
}

/** O remoto "origin" da pasta, reconhecido. Sem git, sem remoto ou host desconhecido: null. */
export function provedorDaPasta(pasta: string, extras?: { gitlab?: string[]; github?: string[] }): Remoto | null {
  try {
    const url = execFileSync("git", ["-C", pasta, "remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 });
    return provedorDaUrl(url, extras);
  } catch { return null; }
}

const idade = (iso: string | undefined, agora: Date) => (iso ? Math.max(0, Math.floor((agora.getTime() - new Date(iso).getTime()) / 86400000)) : 0);

/** O estado do CI de um PR do GitHub (statusCheckRollup): falhou > rodando > ok; vazio: null. Pura. */
export function ciDoRollup(rollup: any[] | undefined | null): EstadoCi {
  if (!rollup?.length) return null;
  let rodando = false;
  for (const c of rollup) {
    if (c.__typename === "StatusContext") {
      const s = String(c.state ?? "").toUpperCase();
      if (s === "FAILURE" || s === "ERROR") return "falhou";
      if (s === "PENDING" || s === "EXPECTED") rodando = true;
    } else {
      const st = String(c.status ?? "").toUpperCase(), co = String(c.conclusion ?? "").toUpperCase();
      if (["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(co)) return "falhou";
      if (st && st !== "COMPLETED") rodando = true;
    }
  }
  return rodando ? "rodando" : "ok";
}

/** Estado de pipeline do GitLab no vocabulário do Atlas. Pura. */
function estadoGitlab(s: string | undefined): ExecucaoCi["estado"] {
  if (s === "success") return "ok";
  if (s === "failed") return "falhou";
  if (s === "canceled" || s === "skipped") return "cancelado";
  if (["running", "pending", "created", "preparing", "waiting_for_resource", "scheduled", "manual"].includes(String(s))) return "rodando";
  return "outro";
}
const ciDoEstado = (e: ExecucaoCi["estado"]): EstadoCi => (e === "ok" || e === "falhou" || e === "rodando" ? e : null);

export function normalizarPrsGithub(lista: any[], agora = new Date()): ItemPr[] {
  return (lista ?? []).map((p) => ({
    numero: Number(p.number), titulo: String(p.title ?? ""), autor: p.author?.login ?? "", url: String(p.url ?? ""),
    idade_dias: idade(p.createdAt, agora), ci: ciDoRollup(p.statusCheckRollup),
    revisores: (p.reviewRequests ?? []).map((r: any) => r.login ?? r.name ?? r.slug).filter(Boolean), rascunho: !!p.isDraft,
  }));
}

export function normalizarMrsGitlab(lista: any[], agora = new Date()): ItemPr[] {
  return (lista ?? []).map((m) => ({
    numero: Number(m.iid), titulo: String(m.title ?? ""), autor: m.author?.username ?? "", url: String(m.web_url ?? ""),
    idade_dias: idade(m.created_at, agora), ci: m.head_pipeline?.status ? ciDoEstado(estadoGitlab(m.head_pipeline.status)) : null,
    revisores: (m.reviewers ?? []).map((r: any) => r.username).filter(Boolean), rascunho: !!(m.draft ?? m.work_in_progress),
  }));
}

const duracao = (de?: string, ate?: string) => (de && ate ? Math.max(0, Math.round((new Date(ate).getTime() - new Date(de).getTime()) / 1000)) : null);

export function normalizarRunsGithub(lista: any[]): ExecucaoCi[] {
  return (lista ?? []).slice(0, 5).map((r) => {
    const co = String(r.conclusion ?? "");
    const estado: ExecucaoCi["estado"] = r.status !== "completed" ? "rodando" : co === "success" ? "ok"
      : ["failure", "timed_out", "startup_failure", "action_required"].includes(co) ? "falhou" : co === "cancelled" || co === "skipped" ? "cancelado" : "outro";
    return { id: Number(r.databaseId), titulo: String(r.displayTitle ?? r.name ?? ""), estado, ramo: String(r.headBranch ?? ""), url: String(r.url ?? ""), em: String(r.createdAt ?? ""), duracao_s: estado === "rodando" ? null : duracao(r.createdAt, r.updatedAt) };
  });
}

export function normalizarPipelinesGitlab(lista: any[]): ExecucaoCi[] {
  return (lista ?? []).slice(0, 5).map((p) => {
    const estado = estadoGitlab(p.status);
    return { id: Number(p.id), titulo: `pipeline #${p.id}${p.sha ? ` · ${String(p.sha).slice(0, 8)}` : ""}`, estado, ramo: String(p.ref ?? ""), url: String(p.web_url ?? ""), em: String(p.created_at ?? ""), duracao_s: estado === "rodando" ? null : duracao(p.created_at, p.updated_at) };
  });
}

/** Issues do GitHub (number, url, login) ou do GitLab (iid, web_url, username) no mesmo formato. Pura. */
export function normalizarIssues(lista: any[], agora = new Date()): ItemIssue[] {
  return (lista ?? []).map((i) => ({
    numero: Number(i.number ?? i.iid), titulo: String(i.title ?? ""), url: String(i.url ?? i.web_url ?? ""),
    responsaveis: (i.assignees ?? []).map((a: any) => a.login ?? a.username).filter(Boolean),
    marco: i.milestone?.title ?? null, idade_dias: idade(i.createdAt ?? i.created_at, agora),
    rotulos: (i.labels ?? []).map((l: any) => (typeof l === "string" ? l : l.name)).filter(Boolean),
  }));
}

/**
 * A milestone da sprint atual: entre as abertas, a que vence primeiro a partir de hoje; sem nenhuma
 * futura, a atrasada mais recente; sem datas, a primeira. Nenhuma: null. Pura.
 */
export function milestoneAtual(lista: any[], agora = new Date()): string | null {
  if (!lista?.length) return null;
  const hoje = new Date(agora.toISOString().slice(0, 10)).getTime();
  const comData = lista.map((m) => ({ t: m.title as string, d: m.due_on ?? m.due_date ?? null })).map((m) => ({ ...m, ms: m.d ? new Date(m.d).getTime() : null }));
  const futuras = comData.filter((m) => m.ms !== null && m.ms >= hoje).sort((a, b) => a.ms! - b.ms!);
  if (futuras.length) return futuras[0].t;
  const passadas = comData.filter((m) => m.ms !== null).sort((a, b) => b.ms! - a.ms!);
  if (passadas.length) return passadas[0].t;
  return comData[0].t ?? null;
}

const CLI: Record<Provedor, string> = { github: "gh", gitlab: "glab" };

/** A resposta de erro legível de uma falha do gh/glab. Pura. */
export function erroDoCli(provedor: Provedor, e: any): { erro: string; como: string } {
  const cli = CLI[provedor];
  if (e?.code === "ENOENT") return { erro: "sem a ferramenta", como: `instale o ${cli} (${provedor === "github" ? "GitHub CLI" : "GitLab CLI"}) no ambiente do pacote, por exemplo com mise use ${cli}` };
  const texto = String(e?.stderr || e?.message || e || "");
  if (/auth login|not logged|401|unauthori[sz]ed|authentication|no token|HTTP 403/i.test(texto)) {
    return { erro: "sem login", como: `rode ${cli} auth login com o ambiente do pacote (na pasta dele) e recarregue a página` };
  }
  if (e?.killed || /ETIMEDOUT/.test(texto)) return { erro: "o provedor demorou demais", como: "tente de novo em instantes" };
  const linhas = texto.trim().split("\n").map((l) => l.trim()).filter(Boolean);
  return { erro: (linhas.at(-1) ?? "erro sem detalhe").slice(0, 200), como: `confira o ${cli} na pasta do pacote` };
}

/** Roda o gh/glab na pasta do pacote e devolve o JSON. Timeout de 20 s. Rejeita com o erro do processo. */
export function rodarCli(provedor: Provedor, args: string[], pasta: string, env: Record<string, string>): Promise<any> {
  return new Promise((ok, falha) => {
    execFile(CLI[provedor], args, { cwd: pasta, env: { ...env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1", GLAB_NO_PROMPT: "1" }, timeout: 20000, maxBuffer: 8 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      if (err) { (err as any).stderr = stderr; return falha(err); }
      try { ok(stdout.trim() ? JSON.parse(stdout) : []); } catch { falha(Object.assign(new Error("resposta que não é JSON"), { stderr: stdout.slice(0, 200) })); }
    });
  });
}
