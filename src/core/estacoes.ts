/**
 * Estações: os serviços contínuos do Atlas (systemd --user), vistos como frota.
 * Os pacotes declaram as estações. Controle por LISTA FECHADA de unidades atlas-*: disparar agora, pausar, retomar.
 * Nenhum nome vindo de fora entra no comando sem estar na lista.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync, mkdirSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { doPacote, type EstacaoDef } from "./pacote.ts";

const pexec = promisify(execFile);

export type Estacao = EstacaoDef;

/** Lista fechada: só o que os pacotes declaram. Unidade precisa começar com atlas-. */
export const ESTACOES: Estacao[] = doPacote.estacoes.filter((e) =>
  /^atlas-[a-z0-9-]+$/.test(e.servico) && (e.timer === null || /^atlas-[a-z0-9-]+$/.test(e.timer)));

/** null = não há systemd --user aqui (ex.: container): as estações não têm como rodar. */
async function propriedades(unidade: string, props: string[]): Promise<Record<string, string> | null> {
  try {
    const { stdout } = await pexec("systemctl", ["--user", "show", unidade, ...props.flatMap((p) => ["-p", p])], { timeout: 5000 });
    return Object.fromEntries(stdout.trim().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  } catch { return null; }
}

const data = (v?: string) => (v && v !== "n/a" && v !== "0" ? new Date(v.replace(/^\w{3} /, "")).toISOString() : null);

export async function estadoDasEstacoes() {
  return Promise.all(ESTACOES.map(async (e) => {
    const s0 = await propriedades(`${e.servico}.service`, ["ActiveState", "SubState", "Result", "ExecMainStartTimestamp", "ExecMainExitTimestamp", "LoadState"]);
    if (!s0 || s0.LoadState === "not-found") {
      return { ...e, estado: s0 ? "não instalada" : "sem agendador", ultima_inicio: null, ultima_fim: null, proxima: null, resultado: null };
    }
    const s = s0;
    const t = (e.timer ? await propriedades(`${e.timer}.timer`, ["ActiveState", "UnitFileState", "NextElapseUSecRealtime", "LastTriggerUSec"]) : null) ?? {};
    const rodando = s.ActiveState === "activating" || (s.ActiveState === "active" && s.SubState === "running");
    const pausada = e.timer ? t.ActiveState !== "active" : false;
    return {
      ...e,
      estado: rodando ? "rodando" : pausada ? "pausada" : s.Result && s.Result !== "success" ? "falhou" : "no ar",
      ultima_inicio: data(s.ExecMainStartTimestamp), ultima_fim: data(s.ExecMainExitTimestamp),
      proxima: data(t.NextElapseUSecRealtime), resultado: s.Result ?? null,
    };
  }));
}

export async function controlar(id: string, acao: "disparar" | "pausar" | "retomar"): Promise<string> {
  const e = ESTACOES.find((x) => x.id === id);
  if (!e) throw new Error("serviço agendado não existe");
  const args = acao === "disparar" ? ["start", "--no-block", `${e.servico}.service`]
    : acao === "pausar" ? ["disable", "--now", `${e.timer}.timer`]
    : ["enable", "--now", `${e.timer}.timer`];
  if (acao !== "disparar" && !e.timer) throw new Error("serviço sem agenda: não há o que pausar");
  await pexec("systemctl", ["--user", ...args], { timeout: 15000 });
  return `${e.nome}: ${acao === "disparar" ? "disparada" : acao === "pausar" ? "pausada" : "retomada"}`;
}

export async function logDaEstacao(id: string, linhas = 60): Promise<string> {
  const e = ESTACOES.find((x) => x.id === id);
  if (!e) throw new Error("serviço agendado não existe");
  const { stdout } = await pexec("journalctl", ["--user", "-u", `${e.servico}.service`, "-n", String(Math.min(linhas, 300)), "--no-pager", "-o", "short-iso"], { timeout: 8000 });
  return stdout;
}

// ---- agenda (estação Configuração) ---------------------------------------------------
// A unit original não é tocada: a agenda nova vai num drop-in
// ~/.config/systemd/user/<timer>.timer.d/atlas-agenda.conf (OnCalendar= vazio zera a lista
// do arquivo e as linhas seguintes valem). "Voltar ao padrão" apaga o drop-in.
// Timer pausado continua pausado: só reinicia o timer que já estava ativo.

const DIR_UNITS = join(homedir(), ".config", "systemd", "user");
const dropIn = (timer: string) => join(DIR_UNITS, `${timer}.timer.d`, "atlas-agenda.conf");

/** Valida cada expressão: texto simples e aceito pelo systemd-analyze calendar. */
export async function validarAgenda(exprs: unknown): Promise<string[]> {
  const lista = (Array.isArray(exprs) ? exprs : [exprs]).map((x) => String(x ?? "").trim()).filter(Boolean);
  if (!lista.length || lista.length > 4) throw new Error("informe de 1 a 4 horários");
  for (const e of lista) {
    if (!/^[A-Za-z0-9*:/,.~ -]{1,60}$/.test(e)) throw new Error(`horário inválido: "${e}"`);
    try { await pexec("systemd-analyze", ["calendar", e], { timeout: 5000 }); }
    catch { throw new Error(`o systemd não entende o horário "${e}"`); }
  }
  return lista;
}

function agendaDoArquivo(texto: string): string[] {
  return [...texto.matchAll(/^OnCalendar=(.+)$/gm)].map((m) => m[1].trim()).filter(Boolean);
}

export async function agendaDasEstacoes() {
  return Promise.all(ESTACOES.filter((e) => e.timer).map(async (e) => {
    const t = e.timer!;
    const arq = join(DIR_UNITS, `${t}.timer`);
    const padrao = existsSync(arq) ? agendaDoArquivo(readFileSync(arq, "utf8")) : [];
    const di = dropIn(t);
    const personalizada = existsSync(di) ? agendaDoArquivo(readFileSync(di, "utf8")) : null;
    const p = (await propriedades(`${t}.timer`, ["ActiveState", "NextElapseUSecRealtime"])) ?? {};
    return {
      id: e.id, nome: e.nome, funcao: e.funcao, timer: t, padrao, personalizada,
      atual: personalizada ?? padrao, ativa: p.ActiveState === "active", proxima: data(p.NextElapseUSecRealtime),
    };
  }));
}

async function recarregar(timer: string) {
  await pexec("systemctl", ["--user", "daemon-reload"], { timeout: 15000 });
  const p = (await propriedades(`${timer}.timer`, ["ActiveState"])) ?? {};
  if (p.ActiveState === "active") await pexec("systemctl", ["--user", "restart", `${timer}.timer`], { timeout: 15000 });
}

function timerDa(id: string): string {
  const e = ESTACOES.find((x) => x.id === id);
  if (!e?.timer) throw new Error("serviço agendado não existe ou não tem agenda");
  return e.timer;
}

export async function definirAgenda(id: string, exprs: unknown): Promise<{ timer: string; agenda: string[] }> {
  const timer = timerDa(id);
  const agenda = await validarAgenda(exprs);
  mkdirSync(dirname(dropIn(timer)), { recursive: true });
  writeFileSync(dropIn(timer), `# Agenda definida na Configuração do Atlas. Apague para voltar ao padrão da unit.\n[Timer]\nOnCalendar=\n${agenda.map((a) => `OnCalendar=${a}`).join("\n")}\n`);
  await recarregar(timer);
  return { timer, agenda };
}

export async function agendaPadrao(id: string): Promise<{ timer: string }> {
  const timer = timerDa(id);
  if (existsSync(dropIn(timer))) rmSync(dropIn(timer));
  try { rmdirSync(dirname(dropIn(timer))); } catch { /* não vazia ou não existe: fica */ }
  await recarregar(timer);
  return { timer };
}
