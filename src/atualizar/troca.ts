/**
 * The state of an update and the way back. This file is copied out of the Atlas folder before the switch,
 * because the recovery has to run even when that folder is half changed: only Node's own modules here.
 *
 * The mark (em-troca.json) exists exactly while the switch is under way. Whoever finds it with no updater
 * running (after a crash or a reboot) undoes the switch. Every step of the way back can be repeated.
 */
import { spawn } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";

export interface OpcoesDeComando { cwd?: string; env?: Record<string, string>; limite?: number }
export type Rodar = (programa: string, args: string[], o?: OpcoesDeComando) => Promise<string>;
/** What the switch and the way back need from the machine. */
export interface Maquina {
  home: string; rodar: Rodar; esperar: (ms: number) => Promise<void>; log: (t: string) => void;
  /** Does something answer HTTP on this local port? */
  responde?: (porta: number) => Promise<boolean>;
}

export type Fase = "conferindo" | "baixando" | "preparando" | "esperando" | "copiando" | "trocando" | "testando" | "voltando" | "pronto" | "falhou" | "voltou" | "ajuda";
export const FIM: Fase[] = ["pronto", "falhou", "voltou", "ajuda"];
/** falhou: nothing had changed. voltou: the previous version is back. ajuda: a person has to look. */
export interface Estado { fase: Fase; de: string; para: string; quem: string; inicio: string; atualizado: string; erro: string | null; backup: string | null; missoes?: number }
export interface Marca { raiz: string; de: string; para: string; ligadas: string[]; saudaveis: string[]; portas: number[] }

export const pastaDoEstado = (home: string) => join(home, ".local", "state", "atlas", "atualizacao");
const arqEstado = (home: string) => join(pastaDoEstado(home), "estado.json");
const arqMarca = (home: string) => join(pastaDoEstado(home), "em-troca.json");
export const pastaDasUnits = (home: string) => join(home, ".config", "systemd", "user");
/** Inside the Atlas folder, so that moving a folder in or out is a rename: the new version (preparo) and the old pieces (anterior). */
export const pastaDeTrabalho = (raiz: string) => join(raiz, ".atualizacao");
/** Built, not versioned: they are switched by renaming. */
export const PASTAS = ["node_modules", join("ui", "dist")];

/** Written whole or not at all, and on the disk before returning. */
export function gravarJson(arq: string, v: unknown): void {
  mkdirSync(dirname(arq), { recursive: true, mode: 0o700 });
  const f = openSync(`${arq}.novo`, "w", 0o600);
  try { writeSync(f, JSON.stringify(v)); fsyncSync(f); } finally { closeSync(f); }
  renameSync(`${arq}.novo`, arq);
  const d = openSync(dirname(arq), "r"); try { fsyncSync(d); } finally { closeSync(d); }
}
const lerJson = (arq: string) => { try { return JSON.parse(readFileSync(arq, "utf8")); } catch { return null; } };
export const lerEstado = (home: string): Estado | null => lerJson(arqEstado(home));
export const lerMarca = (home: string): Marca | null => lerJson(arqMarca(home));
export const marcar = (home: string, m: Marca) => gravarJson(arqMarca(home), m);
export const desmarcar = (home: string) => rmSync(arqMarca(home), { force: true });
export function mudarEstado(home: string, m: Partial<Estado>): Estado {
  const e = { ...(lerEstado(home) ?? { fase: "conferindo", de: "", para: "", quem: "", inicio: new Date().toISOString(), erro: null, backup: null }), ...m, atualizado: new Date().toISOString() } as Estado;
  gravarJson(arqEstado(home), e);
  return e;
}

/** The lines worth reading in what a program said: the ones with the error, or the last ones. Without the stack. */
function explicacao(t: string): string {
  const linhas = t.replace(/\x1b\[[0-9;]*m/g, "").split("\n").filter((l) => l.trim() && !/^\s*at /.test(l)), i = linhas.findIndex((l) => /error|erro\b|fatal|failed/i.test(l));
  return (i >= 0 ? linhas.slice(i, i + 5) : linhas.slice(-5)).join("\n").slice(0, 600);
}

/** Runs a program without a shell. The error carries the end of what it said. */
export const rodarDeVerdade: Rodar = (programa, args, o = {}) => new Promise((ok, erro) => {
  const p = spawn(programa, args, { cwd: o.cwd, env: { ...process.env, ...o.env }, stdio: ["ignore", "pipe", "pipe"], timeout: o.limite ?? 120_000 });
  let saida = "", err = "";
  p.stdout.on("data", (d) => { if (saida.length < 32e6) saida += d; }); p.stderr.on("data", (d) => { err = (err + d).slice(-20_000); });
  p.on("error", (e: any) => erro(new Error(e.code === "ENOENT" ? `falta o programa ${programa} nesta máquina` : e.message)));
  p.on("close", (codigo, sinal) => {
    if (codigo === 0) return ok(saida);
    const fim = explicacao(err.trim() || saida.trim());
    erro(new Error(`${programa.split("/").pop()} ${sinal ? "passou do tempo" : "falhou"}${fim ? `: ${fim}` : ""}`));
  });
});

export const git = (m: Maquina, raiz: string, args: string[], limite?: number) =>
  m.rodar("git", ["-c", "core.hooksPath=/dev/null", "-c", "tar.umask=0002", ...args], { cwd: raiz, env: { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" }, limite });
export const systemctl = (m: Maquina, ...args: string[]) => m.rodar("systemctl", ["--user", ...args], { limite: 200_000 });

async function respondeDeVerdade(porta: number): Promise<boolean> {
  try { await fetch(`http://127.0.0.1:${porta}/`, { redirect: "manual", signal: AbortSignal.timeout(4000) }); return true; } catch { return false; }
}

/** Everything answers, and stays up for a few seconds without restarting. Throws saying what did not. On the way back it does not give up early. */
export async function conferirNoAr(m: Maquina, saudaveis: string[], portas: number[], desistirCedo = false): Promise<void> {
  const responde = m.responde ?? respondeDeVerdade;
  const ver = async () => Promise.all(saudaveis.map(async (u) => {
    const s = await systemctl(m, "show", u, "-p", "ActiveState", "-p", "NRestarts");
    return { u, ativa: /ActiveState=active/.test(s), vezes: Number(/NRestarts=(\d+)/.exec(s)?.[1] ?? 0) };
  }));
  let faltam = portas;
  const inicio = await ver();
  for (let i = 0; i < 90; i++) {
    const r = await Promise.all(faltam.map(responde));
    faltam = faltam.filter((_, n) => !r[n]);
    if (!faltam.length) break;
    // Down three times since the start: it will not come up by waiting.
    const caindo = desistirCedo && i % 5 === 4 && (await ver()).find((d, n) => d.vezes - inicio[n].vezes >= 3);
    if (caindo) throw new Error(`o serviço ${caindo.u} não ficou no ar`);
    await m.esperar(1000);
  }
  if (faltam.length) throw new Error(`o Atlas não respondeu depois de subir (porta ${faltam.join(", ")})`);
  const antes = await ver(); await m.esperar(8000); const depois = await ver();
  const ruim = depois.find((d, i) => !d.ativa || d.vezes !== antes[i].vezes);
  if (ruim) throw new Error(`o serviço ${ruim.u} não ficou no ar`);
}

/** Back to the previous version, from whatever point the switch stopped. Without a mark, does nothing. */
export async function desfazer(m: Maquina, motivo: string): Promise<void> {
  const x = lerMarca(m.home);
  if (!x) return;
  mudarEstado(m.home, { fase: "voltando", erro: motivo });
  try {
    // One by one: a service that is gone must not hold the others. What does not come up shows in the check below.
    const cada = (acao: string) => Promise.all(x.ligadas.map((u) => systemctl(m, acao, u).catch((e) => m.log(`${acao} ${u}: ${e.message}`))));
    await cada("stop");
    // A checkout cut in the middle leaves a lock and files of the new version that git does not know yet: finish
    // it first, so that going back removes them. The folder had no local change when the switch began.
    rmSync(join(x.raiz, ".git", "index.lock"), { force: true });
    await git(m, x.raiz, ["reset", "--hard", "--quiet", x.para]);
    await git(m, x.raiz, ["reset", "--hard", "--quiet", x.de]);
    for (const p of PASTAS) {
      const guardada = join(pastaDeTrabalho(x.raiz), "anterior", p), usada = join(x.raiz, p);
      if (!existsSync(guardada)) continue;
      rmSync(usada, { recursive: true, force: true });
      mkdirSync(dirname(usada), { recursive: true });
      renameSync(guardada, usada);
    }
    const units = join(pastaDoEstado(m.home), "units");
    for (const u of existsSync(units) ? readdirSync(units) : []) copyFileSync(join(units, u), join(pastaDasUnits(m.home), u));
    await systemctl(m, "daemon-reload");
    await cada("reset-failed");
    await cada("start");
  } catch (e: any) {
    // The mark stays: the next start of the recovery tries again.
    mudarEstado(m.home, { fase: "ajuda", erro: `${motivo}\nE não consegui voltar sozinho: ${e.message}` });
    throw e;
  }
  desmarcar(m.home);
  try { await conferirNoAr(m, x.saudaveis, x.portas); }
  catch (e: any) { mudarEstado(m.home, { fase: "ajuda", erro: `${motivo}\nA versão anterior está de volta, mas ${e.message}` }); return; }
  rmSync(pastaDeTrabalho(x.raiz), { recursive: true, force: true });
  mudarEstado(m.home, { fase: "voltou", erro: motivo });
  m.log(`de volta à versão anterior: ${motivo}`);
}

/** What the recovery needs, outside the Atlas folder. */
export function guardarSaida(home: string, origem: string): void {
  const codigo = join(pastaDoEstado(home), "codigo"), units = join(pastaDoEstado(home), "units");
  for (const p of [codigo, units]) { rmSync(p, { recursive: true, force: true }); mkdirSync(p, { recursive: true, mode: 0o700 }); }
  for (const f of ["troca.ts", "retomar.ts"]) { copyFileSync(join(origem, f), join(codigo, f)); chmodSync(join(codigo, f), 0o600); }
  gravarJson(join(codigo, "package.json"), { type: "module" });
  const de = pastaDasUnits(home);
  for (const u of existsSync(de) ? readdirSync(de) : []) if (/^atlas-[a-z0-9-]+@?\.(service|timer|path)$/.test(u)) copyFileSync(join(de, u), join(units, u));
}
