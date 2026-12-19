/**
 * Rotas de leitura do repositório do pacote (plano 9B): PRs/MRs, CI do branch principal e issues da sprint.
 * Tudo pelo gh ou pelo glab da máquina, no ambiente do pacote, sem escrever nada. Cache de 60 s por rota.
 * Erros (sem login, sem a ferramenta) voltam com status 200 e { erro, como }: o painel ensina o caminho.
 */
import { execFileSync } from "node:child_process";
import type { RotaCore } from "../pacote.ts";
import {
  erroDoCli, milestoneAtual, normalizarIssues, normalizarMrsGitlab, normalizarPipelinesGitlab, normalizarPrsGithub,
  normalizarRunsGithub, provedorDaPasta, rodarCli, type Provedor, type Remoto,
} from "./provedor.ts";

export interface DepsRepo {
  pasta: () => string;
  remoto: (pasta: string) => Remoto | null;
  env: (pasta: string) => Record<string, string>;
  rodar: (provedor: Provedor, args: string[], pasta: string, env: Record<string, string>) => Promise<any>;
  ramoPadrao: (pasta: string) => string | null;
  agora?: () => Date;
}

const CAMPOS_PR = "number,title,author,url,createdAt,isDraft,reviewRequests,statusCheckRollup";
const CAMPOS_ISSUE = "number,title,url,assignees,milestone,createdAt,labels";
const CACHE_MS = 60000;
const PARADO_DIAS = 2;

/** O branch padrão do remoto pelo git local (origin/HEAD); sem ele, null (a rota pergunta ao provedor). */
export function ramoPadraoDaPasta(pasta: string): string | null {
  try {
    const r = execFileSync("git", ["-C", pasta, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim();
    return r.replace(/^origin\//, "") || null;
  } catch { return null; }
}

export function rotasRepo(deps: DepsRepo): Record<string, RotaCore> {
  const cache = new Map<string, { em: number; corpo: unknown }>();
  const agora = () => deps.agora?.() ?? new Date();
  const ok = (corpo: unknown) => ({ status: 200, corpo });

  /** Monta o contexto (pasta, remoto, ambiente) e responde do cache; erro do CLI vira { erro, como }. */
  const ler = (chave: string, f: (c: { pasta: string; r: Remoto; env: Record<string, string>; cli: (args: string[]) => Promise<any> }) => Promise<object>): Promise<{ status: number; corpo: unknown }> => (async () => {
    const pasta = deps.pasta();
    const r = deps.remoto(pasta);
    if (!r) return ok({ provedor: null, erro: "sem repositório", como: "a pasta deste pacote não tem um remoto git do GitHub ou do GitLab" });
    const k = `${pasta}|${chave}`;
    const c = cache.get(k);
    if (c && agora().getTime() - c.em < CACHE_MS) return ok(c.corpo);
    let env: Record<string, string>;
    try { env = deps.env(pasta); } catch (e: any) { return ok({ provedor: r.provedor, repositorio: r.url, erro: "o ambiente do pacote não carregou", como: String(e?.message ?? e).slice(0, 300) }); }
    try {
      const corpo = { provedor: r.provedor, repositorio: r.url, ...(await f({ pasta, r, env, cli: (args) => deps.rodar(r.provedor, args, pasta, env) })) };
      cache.set(k, { em: agora().getTime(), corpo });
      return ok(corpo);
    } catch (e: any) {
      return ok({ provedor: r.provedor, repositorio: r.url, ...erroDoCli(r.provedor, e) });
    }
  })();

  // O usuário do glab (o --author do glab não aceita @me). Guardado por pasta.
  const usuarios = new Map<string, string>();
  const euNoGitlab = async (pasta: string, cli: (a: string[]) => Promise<any>) => {
    if (!usuarios.has(pasta)) usuarios.set(pasta, String((await cli(["api", "user"]))?.username ?? ""));
    return usuarios.get(pasta)!;
  };

  return {
    "GET /repo/prs": (u) => {
      const de = (["revisar", "meus", "parados"] as const).find((x) => x === u.searchParams.get("de")) ?? "revisar";
      return ler(`prs:${de}`, async ({ pasta, r, cli }) => {
        if (r.provedor === "github") {
          const filtro = de === "revisar" ? ["--search", "review-requested:@me"] : de === "meus" ? ["--author", "@me"] : [];
          let itens = normalizarPrsGithub(await cli(["pr", "list", "--state", "open", "--limit", de === "parados" ? "50" : "30", "--json", CAMPOS_PR, ...filtro]), agora());
          if (de === "parados") itens = itens.filter((p) => !p.rascunho && p.idade_dias >= PARADO_DIAS);
          return { de, itens };
        }
        const filtro = de === "revisar" ? ["--reviewer=@me"] : de === "meus" ? [`--author=${await euNoGitlab(pasta, cli)}`] : ["--not-draft"];
        let itens = normalizarMrsGitlab(await cli(["mr", "list", "-F", "json", "--per-page", de === "parados" ? "50" : "30", ...filtro]), agora());
        if (de === "parados") itens = itens.filter((p) => !p.rascunho && p.idade_dias >= PARADO_DIAS);
        return { de, itens };
      });
    },

    "GET /repo/ci": () => ler("ci", async ({ pasta, r, cli }) => {
      const ramo = deps.ramoPadrao(pasta)
        ?? (r.provedor === "github" ? (await cli(["repo", "view", "--json", "defaultBranchRef"]))?.defaultBranchRef?.name : (await cli(["api", "projects/:fullpath"]))?.default_branch)
        ?? "main";
      const execucoes = r.provedor === "github"
        ? normalizarRunsGithub(await cli(["run", "list", "--branch", ramo, "--limit", "5", "--json", "databaseId,displayTitle,status,conclusion,createdAt,updatedAt,url,headBranch"]))
        : normalizarPipelinesGitlab(await cli(["ci", "list", "-F", "json", "--per-page", "5", "--ref", ramo]));
      return { ramo, execucoes };
    }),

    "GET /repo/issues": () => ler("issues", async ({ r, cli }) => {
      if (r.provedor === "github") {
        const marco = milestoneAtual(await cli(["api", "repos/{owner}/{repo}/milestones?state=open&per_page=50"]), agora());
        const daSprint = marco ? ["--milestone", marco] : [];
        const minhas = normalizarIssues(await cli(["issue", "list", "--state", "open", "--assignee", "@me", "--limit", "30", "--json", CAMPOS_ISSUE, ...daSprint]), agora());
        const total = marco ? (await cli(["issue", "list", "--state", "open", "--limit", "200", "--json", "number", ...daSprint])).length : null;
        return { marco, itens: minhas, total_abertas_no_marco: total };
      }
      const marco = milestoneAtual(await cli(["api", "projects/:fullpath/milestones?state=active&per_page=50"]), agora());
      const daSprint = marco ? ["--milestone", marco] : [];
      const minhas = normalizarIssues(await cli(["issue", "list", "--assignee=@me", "-O", "json", "--per-page", "30", ...daSprint]), agora());
      const total = marco ? (await cli(["issue", "list", "-O", "json", "--per-page", "100", ...daSprint])).length : null;
      return { marco, itens: minhas, total_abertas_no_marco: total };
    }),
  };
}

/** As dependências de verdade: pasta e ambiente do pacote, git e o gh/glab da máquina. */
export async function depsDoRepo(): Promise<DepsRepo> {
  const { ambienteDaIA, pastaDaMissao } = await import("../motores/ambiente.ts");
  return { pasta: pastaDaMissao, remoto: (p) => provedorDaPasta(p), env: (p) => ambienteDaIA(p, {}), rodar: rodarCli, ramoPadrao: ramoPadraoDaPasta };
}
