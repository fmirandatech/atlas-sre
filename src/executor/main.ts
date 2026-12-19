#!/usr/bin/env node
/**
 * Executor não-prod do Atlas SRE (fase 5).
 *
 *   node src/executor/main.ts            # avalia os findings abertos contra o catálogo
 *   node src/executor/main.ts --dry-run  # só mostra, não grava
 *
 * MODO SOMBRA (padrão): não faz SSH nem executa nada. Grava em atlas.acoes o que
 * faria, onde e com qual comando; o operador avalia na ponte ("faria isso" / "não
 * faria") e isso mede a taxa de acerto antes de qualquer execução real.
 *
 * MODO REAL exige as três chaves ao mesmo tempo:
 *   1. ATLAS_EXECUTOR_MODO=real
 *   2. o id da ação em ATLAS_EXECUTOR_ACOES (lista separada por vírgula)
 *   3. a exceção de SSH no CLAUDE.md do workspace (decisão do operador, fora do código)
 * Mesmo em modo real, produção, protegido e host desconhecido nunca casam
 * (src/executor/catalogo.ts) e cada execução mede antes e depois.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { config } from "../config.ts";
import { pool, q } from "../db/client.ts";
import { migrate } from "../db/migrate.ts";
import { doPacote } from "../core/pacote.ts";
import { carregarCatalogos, decidir, type FindingExec, type HostInv, type Plano } from "./catalogo.ts";

const pexec = promisify(execFile);
const dry = process.argv.includes("--dry-run");
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

/**
 * Avisos do cliente OpenSSH que não são erro do comando (ex.: "connection is not using a
 * post-quantum key exchange algorithm"): poluíam toda saída e faziam timeout parecer falha do host.
 * Pura, testada.
 */
export function limparAvisosSsh(t: string): string {
  return String(t ?? "").split("\n").filter((l) => !/^\*\* (WARNING: connection is not using a post-quantum|This session may be vulnerable|The server may need to be upgraded)/.test(l.trim())
    && !/^Warning: Permanently added .* to the list of known hosts/.test(l.trim())).join("\n").trim();
}

export class SshTempoEsgotado extends Error {
  parcial: string;
  constructor(segundos: number, parcial: string) {
    super(`o comando passou de ${segundos} s e foi interrompido (não é erro do host)${parcial ? `; saída parcial:\n${parcial}` : ""}`);
    this.parcial = parcial;
  }
}

export async function ssh(host: string, cmd: string, timeoutMs = 600_000): Promise<string> {
  try {
    const { stdout, stderr } = await pexec("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "LogLevel=ERROR", host, cmd],
      { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024 });
    const err = limparAvisosSsh(stderr);
    return (stdout + (err ? `\n${err}` : "")).trim().slice(0, 4000);
  } catch (e: any) {
    const saida = `${e.stdout ?? ""}${e.stderr ? `\n${limparAvisosSsh(e.stderr)}` : ""}`.trim().slice(0, 3000);
    if (e.killed || e.signal === "SIGTERM") throw new SshTempoEsgotado(Math.round(timeoutMs / 1000), saida);
    const err = new Error(`saiu com código ${e.code ?? "?"}${saida ? `:\n${saida}` : ""}`) as any;
    err.stderr = saida;
    throw err;
  }
}

async function managerQueResponde(cluster: string): Promise<string | null> {
  const ms = await q<any>(`SELECT hostname FROM atlas.hosts WHERE ativo AND cluster=$1 AND papel='managers' ORDER BY hostname`, [cluster]);
  for (const m of ms) {
    try { await ssh(m.hostname, "docker node ls -q >/dev/null", 20_000); return m.hostname; } catch { /* próximo */ }
  }
  return null;
}

function titulo(p: Plano): string {
  const onde = p.alvo === "manager" ? `${p.params.servico} (${p.cluster})` : `${p.host}${p.params.mount ? ` ${p.params.mount}` : ""}`;
  return `${p.acao.descricao.split(",")[0].replace(/\.$/, "")}: ${onde}`;
}

export async function executarReal(p: Plano): Promise<{ status: "executada" | "falhou"; host: string | null; antes?: string; depois?: string; motivo?: string }> {
  const host = p.alvo === "manager" ? await managerQueResponde(p.cluster) : p.host;
  if (!host) return { status: "falhou", host: null, motivo: "nenhum manager do cluster respondeu" };
  let antes: string;
  try { antes = await ssh(host, p.comandos.medir, 60_000); }
  catch (e: any) { return { status: "falhou", host, motivo: `medição antes falhou, nada foi executado: ${e.message}` }; }
  try { await ssh(host, p.comandos.comando); }
  catch (e: any) { return { status: "falhou", host, antes, motivo: `comando falhou: ${e.message}` }; }
  const depois = await ssh(host, p.comandos.verificar, 60_000).catch((e) => `verificação falhou: ${e.message}`);
  return { status: "executada", host, antes, depois };
}

async function main(): Promise<number> {
  if (config.paused) { log("PAUSED presente."); return 0; }
  await migrate();
  const catalogo = carregarCatalogos(doPacote.acoes);
  const real = config.executor.modo === "real";
  const liberadas = new Set(config.executor.acoes);

  const findings = await q<FindingExec>(
    `SELECT id, fingerprint, source, familia, hostname, cluster, evidencia, first_seen
       FROM atlas.findings WHERE status='aberto' AND severity IN ('warn','crit') AND source IN ('prometheus','swarm','kube')`);
  const inv = new Map<string, HostInv>((await q<any>(
    `SELECT hostname, classe, protegido, cluster FROM atlas.hosts WHERE ativo`)).map((h) => [h.hostname, h]));

  let propostas = 0, bloqueadas = 0, executadas = 0;
  for (const f of findings) {
    for (const acao of catalogo) {
      const d = decidir(acao, f, inv);
      if (!d) continue;

      // Uma proposta por finding+ação enquanto o finding estiver aberto; limite diário por alvo.
      const [ja] = await q<any>(`SELECT id FROM atlas.acoes WHERE finding_id=$1 AND acao=$2 AND status<>'falhou' LIMIT 1`, [f.id, acao.id]);
      if (ja) continue;
      const alvoRef = d.ok ? (d.plano.params.servico ?? d.plano.params.mount ?? null) : null;
      if (d.ok) {
        const [{ n }] = await q<any>(
          `SELECT count(*)::int AS n FROM atlas.acoes WHERE acao=$1 AND coalesce(host,'')=coalesce($2,'') AND coalesce(alvo_ref,'')=coalesce($3,'')
             AND status IN ('proposta','executada') AND criado_em::date=current_date`, [acao.id, d.plano.host, alvoRef]);
        if (n >= acao.limite_por_dia) continue;
      }

      const modoReal = real && liberadas.has(acao.id) && d.ok;
      let reg: { status: string; host: string | null; antes?: string; depois?: string; motivo?: string };
      if (!d.ok) { reg = { status: "bloqueada", host: f.hostname, motivo: d.motivo }; bloqueadas++; }
      else if (!modoReal) { reg = { status: "proposta", host: d.plano.alvo === "manager" ? `manager de ${d.plano.cluster}` : d.plano.host }; propostas++; }
      else if (dry) { reg = { status: "proposta", host: d.plano.host, motivo: "dry-run" }; }
      else { reg = await executarReal(d.plano); if (reg.status === "executada") executadas++; }

      const tit = d.ok ? titulo(d.plano) : `${acao.descricao.split(",")[0].replace(/\.$/, "")}: ${f.hostname ?? f.cluster}`;
      log(`${(modoReal ? "REAL " : "sombra ")}${reg.status.padEnd(9)} ${acao.id} · ${tit}${reg.motivo ? ` (${reg.motivo})` : ""}`);
      if (dry) continue;
      await q(
        `INSERT INTO atlas.acoes (finding_id, acao, modo, status, motivo, host, cluster, alvo_ref, titulo, comandos, antes, depois)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [f.id, acao.id, modoReal ? "real" : "sombra", reg.status, reg.motivo ?? null, reg.host, f.cluster, alvoRef, tit,
         d.ok ? d.plano.comandos : {}, reg.antes ?? null, reg.depois ?? null]);
    }
  }
  log(`modo ${real ? "real (só as ações liberadas)" : "sombra"} · propostas ${propostas} · bloqueadas ${bloqueadas} · executadas ${executadas}`);
  return 0;
}

if (import.meta.filename === process.argv[1]) {
  const code = await main().catch((e) => { console.error(e); return 1; });
  await pool.end();
  process.exit(code);
}
