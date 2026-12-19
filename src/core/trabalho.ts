/**
 * Cópia de trabalho por missão (plano 10): o agente que escreve código (trabalho: copia) roda num
 * git worktree próprio, num branch novo, fora da pasta da pessoa. A pasta, o branch e as mudanças
 * não commitadas dela não são tocados. As cópias ficam em ~/.local/share/atlas/trabalho/<pacote>/<missão>,
 * fora do repositório, para as ferramentas do projeto (tsc, eslint, jest) não enxergarem a cópia.
 * git sempre com argumentos separados (sem shell) e com timeout.
 */
import { execFile, execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

export class SemGit extends Error {
  constructor(pasta: string) { super(`o implementador trabalha num branch próprio, e a pasta ${pasta} não é um repositório git`); }
}
export class MudancaPendente extends Error {
  constructor(msg = "a cópia tem mudanças que não foram commitadas; confirme para descartar mesmo assim") { super(msg); }
}

export type Git = (args: string[], cwd: string) => Promise<string>;
export const gitDaMaquina: Git = (args, cwd) => new Promise((ok, falha) => {
  execFile("git", args, { cwd, timeout: 60000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } },
    (e, out, err) => (e ? falha(Object.assign(e, { stderr: err })) : ok(out.trim())));
});

/** Onde ficam as cópias de um pacote. */
export const dirTrabalho = (pacote: string) => join(homedir(), ".local", "share", "atlas", "trabalho", pacote);

const slug = (t: string) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

/** atlas/<id>-<assunto>; com o nome em uso, ganha -2, -3... Pura. */
export function nomeDoRamo(id: number, titulo: string, existentes: string[]): string {
  const s = slug(titulo), base = s ? `atlas/${id}-${s}` : `atlas/${id}`;
  const usados = new Set(existentes);
  if (!usados.has(base)) return base;
  for (let i = 2; ; i++) if (!usados.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** O cwd da missão: o mesmo subcaminho do pacote dentro do repositório, agora dentro da cópia. Pura. */
export function cwdNaCopia(pastaPacote: string, raiz: string, copia: string): string {
  const rel = relative(raiz, pastaPacote);
  return rel ? join(copia, rel) : copia;
}

/** `git worktree list --porcelain` em { caminho, ramo }. Pura. */
export function lerWorktrees(porcelain: string): { caminho: string; ramo: string | null }[] {
  return porcelain.split(/\n\n+/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const caminho = /^worktree (.+)$/m.exec(b)?.[1] ?? "";
    const r = /^branch refs\/heads\/(.+)$/m.exec(b)?.[1] ?? null;
    return { caminho, ramo: r };
  }).filter((w) => w.caminho);
}

const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
const dentro = (base: string, p: string) => p === base || p.startsWith(base + sep);

export interface Copia { copia: string; cwd: string; ramo: string; base: string; raiz: string; remoto: boolean }

/** Cria (ou devolve, se já existe) a cópia da missão. Pasta sem git: SemGit. */
export async function criarCopia(o: { pasta: string; missaoId: number; titulo: string; dir: string; git?: Git }): Promise<Copia> {
  const git = o.git ?? gitDaMaquina;
  let raiz: string;
  try { raiz = real(await git(["rev-parse", "--show-toplevel"], o.pasta)); } catch { throw new SemGit(o.pasta); }
  const pasta = real(o.pasta);
  const copia = join(o.dir, String(o.missaoId));
  const remotos = (await git(["remote"], raiz).catch(() => "")).split("\n").filter(Boolean);
  const remoto = remotos.includes("origin");

  // Cópia registrada que sumiu do disco (reboot, limpeza manual): o git só deixa recriar depois do prune.
  await git(["worktree", "prune"], raiz).catch(() => {});
  // Já existe (continuar ou intervir): devolve a mesma.
  const existentes = lerWorktrees(await git(["worktree", "list", "--porcelain"], raiz));
  const ja = existentes.find((w) => real(w.caminho) === real(copia));
  if (ja && existsSync(copia)) {
    const base = remoto ? await baseDoRemoto(git, raiz, false) : "HEAD";
    return { copia, cwd: cwdNaCopia(pasta, raiz, copia), ramo: ja.ramo ?? "", base, raiz, remoto };
  }

  const base = remoto ? await baseDoRemoto(git, raiz, true) : "HEAD";
  // O nome evita os branches locais e os remotos (um atlas/<id> antigo, com MR já aceito, não pode ser confundido).
  const locais = (await git(["branch", "--list", "atlas/*", "--format=%(refname:short)"], raiz).catch(() => "")).split("\n").filter(Boolean);
  const remotos_ = remoto ? (await git(["branch", "-r", "--list", "origin/atlas/*", "--format=%(refname:short)"], raiz).catch(() => "")).split("\n").filter(Boolean).map((r) => r.replace(/^origin\//, "")) : [];
  const ramo = nomeDoRamo(o.missaoId, o.titulo, [...locais, ...remotos_]);
  mkdirSync(dirname(copia), { recursive: true });
  await git(["worktree", "add", "-q", "-b", ramo, copia, base], raiz);
  const cwd = cwdNaCopia(pasta, raiz, copia);
  if (!existsSync(cwd)) {
    await git(["worktree", "remove", "--force", copia], raiz).catch(() => {});
    await git(["branch", "-D", ramo], raiz).catch(() => {});
    throw new Error(`a pasta do pacote (${relative(raiz, pasta)}) não existe no branch ${base}: faça o commit e o push dela antes de pôr o implementador para trabalhar`);
  }
  await excluirDoGit(git, raiz, ".claude/settings.local.json");
  return { copia, cwd, ramo, base, raiz, remoto };
}

/** origin/<branch padrão>, depois de um fetch (sem rede: o que já se conhece); sem nada, HEAD. */
async function baseDoRemoto(git: Git, raiz: string, buscar: boolean): Promise<string> {
  if (buscar) await git(["fetch", "-q", "origin"], raiz).catch(() => {});
  const padrao = await git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], raiz).catch(() => "");
  if (padrao) return padrao;
  for (const r of ["origin/main", "origin/master"]) if (await git(["rev-parse", "--verify", "-q", r], raiz).then(() => true, () => false)) return r;
  return "HEAD";
}

/** Põe um caminho no exclude local do repositório (.git/info/exclude, nunca o .gitignore da pessoa). O "permitir sempre" não vai parar no MR. */
async function excluirDoGit(git: Git, raiz: string, caminho: string): Promise<void> {
  try {
    const arq = resolve(raiz, await git(["rev-parse", "--git-path", "info/exclude"], raiz));
    const atual = existsSync(arq) ? readFileSync(arq, "utf8") : "";
    if (!atual.split("\n").includes(caminho)) { mkdirSync(dirname(arq), { recursive: true }); appendFileSync(arq, `${atual && !atual.endsWith("\n") ? "\n" : ""}${caminho}\n`); }
  } catch { /* sem exclude: o harness ainda pergunta antes do commit */ }
}

/** Se a cópia tem mudança não commitada e quantos commits do branch não estão em nenhum remoto. */
export async function estadoDaCopia(copia: string, git: Git = gitDaMaquina, ramo?: string | null): Promise<{ pendente: boolean; naoPublicados: number }> {
  const s = await git(["status", "--porcelain"], copia).catch(() => "");
  let naoPublicados = 0;
  if (ramo) naoPublicados = Number(await git(["rev-list", "--count", ramo, "--not", "--remotes"], copia).catch(() => "0")) || 0;
  return { pendente: s.length > 0, naoPublicados };
}

/** Remove a cópia e o branch local (o remoto fica). Com mudança pendente, só com forcar. */
export async function descartarCopia(pasta: string, copia: string, ramo: string | null, forcar: boolean, git: Git = gitDaMaquina): Promise<void> {
  // Commit que não foi para nenhum remoto se perderia com o branch: sem forcar, recusa (com ou sem a pasta da cópia).
  if (!forcar && ramo) {
    const n = Number(await git(["rev-list", "--count", ramo, "--not", "--remotes"], pasta).catch(() => "0")) || 0;
    if (n > 0) throw new MudancaPendente(`o branch ${ramo} tem ${n} commit${n > 1 ? "s" : ""} que ainda não ${n > 1 ? "foram publicados" : "foi publicado"} (push); confirme para descartar mesmo assim`);
  }
  if (existsSync(copia)) {
    if (!forcar && (await estadoDaCopia(copia, git)).pendente) throw new MudancaPendente();
    await git(["worktree", "remove", ...(forcar ? ["--force"] : []), copia], pasta);
  } else {
    await git(["worktree", "prune"], pasta).catch(() => {});
  }
  if (ramo && ramo.startsWith("atlas/")) await git(["branch", "-D", ramo], pasta).catch(() => {});
}

/** As cópias deste pacote (as worktrees dentro do dir de trabalho), com o id da missão. */
export async function listarCopias(pasta: string, dir: string, git: Git = gitDaMaquina): Promise<{ missao: number; copia: string; ramo: string | null }[]> {
  let porcelain = "";
  try { porcelain = await git(["worktree", "list", "--porcelain"], pasta); } catch { return []; }
  const d = real(dir);
  return lerWorktrees(porcelain).filter((w) => dentro(d, real(w.caminho)) && real(w.caminho) !== d)
    .map((w) => ({ missao: Number(relative(d, real(w.caminho)).split(sep)[0]), copia: w.caminho, ramo: w.ramo }))
    .filter((w) => Number.isInteger(w.missao) && w.missao > 0);
}

/**
 * A pasta em que a rodada da missão roda: a cópia (criada ou reaproveitada) para o agente com
 * trabalho em cópia; undefined para os outros (que rodam na pasta do pacote). Grava a cópia na missão uma vez.
 */
export async function copiaDaRodada(
  m: { id: number; titulo: string; pasta_trabalho?: string | null; ramo?: string | null },
  ag: { trabalho?: string } | undefined,
  d: { criar: (o: { pasta: string; missaoId: number; titulo: string; dir: string }) => Promise<Copia>; gravar: (id: number, c: Copia) => Promise<void>; pasta: string; dir: string },
): Promise<string | undefined> {
  if (ag?.trabalho !== "copia") return undefined;
  const c = await d.criar({ pasta: d.pasta, missaoId: m.id, titulo: m.titulo, dir: d.dir });
  if (m.pasta_trabalho !== c.copia || m.ramo !== c.ramo) await d.gravar(m.id, c);
  return c.cwd;
}

export interface MrDoRamo { numero: number; url: string; estado: "aberto" | "aceito" | "fechado" }

/** O MR do branch, pela lista do gh (state) ou do glab (state). Havendo um aberto, ele vale. Pura. */
export function mrDoRamo(provedor: "github" | "gitlab", lista: any[]): MrDoRamo | null {
  const est = (s: string): MrDoRamo["estado"] => (/^(OPEN|opened)$/.test(s) ? "aberto" : /^(MERGED|merged)$/.test(s) ? "aceito" : "fechado");
  const l = (lista ?? []).map((x) => ({ numero: Number(provedor === "github" ? x.number : x.iid), url: String(provedor === "github" ? x.url : x.web_url), estado: est(String(x.state ?? "")) }));
  return l.find((x) => x.estado === "aberto") ?? l[0] ?? null;
}

/** A cópia sai sozinha só quando o MR dela foi aceito ou fechado, a missão acabou e nada se perderia (sem mudança pendente nem commit não publicado). Pura. */
export const deveLimpar = (mr: { estado: string } | null, e: { pendente: boolean; naoPublicados: number; emAndamento: boolean }) =>
  !!mr && mr.estado !== "aberto" && !e.pendente && e.naoPublicados === 0 && !e.emAndamento;

/** Onde a sessão da missão vive: a cópia (com o subcaminho do pacote) ou null para missão sem cópia. Para "assumir no terminal". */
export function cwdDaMissao(pastaPacote: string, copia: string | null | undefined): string | null {
  if (!copia) return null;
  try {
    const raiz = real(execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: pastaPacote, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 }).trim());
    return cwdNaCopia(real(pastaPacote), raiz, copia);
  } catch { return copia; }
}
