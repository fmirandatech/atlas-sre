/** Medições locais (funções puras sobre os dados do SO), usadas pela ferramenta e pelo sensor. */
import { statfsSync } from "node:fs";
import { loadavg, cpus, hostname } from "node:os";

export const MONTAGENS = (process.env.ATLAS_EXEMPLO_MONTAGENS ?? "/").split(",").map((s) => s.trim()).filter(Boolean);

export function usoDeDisco(montagem: string) {
  const s = statfsSync(montagem);
  const total = s.blocks * s.bsize, livre = s.bavail * s.bsize;
  return { montagem, total_gb: +(total / 1e9).toFixed(1), livre_gb: +(livre / 1e9).toFixed(1), usado_pct: total ? +(100 * (1 - livre / total)).toFixed(1) : 0 };
}

export function carga() {
  const [l1, l5, l15] = loadavg();
  const n = cpus().length || 1;
  return { cpus: n, load1: l1, load5: l5, load15: l15, load5_por_cpu: +(l5 / n).toFixed(2) };
}

export type Sev = "ok" | "warn" | "crit";
export function severidade(valor: number, warn: number, crit: number): Sev {
  return valor >= crit ? "crit" : valor >= warn ? "warn" : "ok";
}

/** Nome do host no inventário do Atlas: maiúsculo, só letras, números e hífen. */
export function nomeLocal(h = hostname()): string {
  return (h.split(".")[0].toUpperCase().replace(/[^A-Z0-9-]/g, "-").replace(/^-+/, "") || "LOCAL").padEnd(3, "0");
}
