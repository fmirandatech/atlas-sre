#!/usr/bin/env node
/**
 * Orquestrador do briefing do Atlas (núcleo desde 17/12/2026; herdado do Bom Dia), configurado pelo
 * bloco briefing: do .atlas/pacote.yaml da instância (ATLAS_PACOTE).
 *
 *   node src/briefing/main.ts daily
 *   node src/briefing/main.ts weekly
 *   node src/briefing/main.ts daily --dry-run --only=jira
 *   node src/briefing/main.ts daily --date=2026-08-24
 *
 * A ordem é: coletar fatos -> gravar -> diffar contra ontem -> só então chamar o
 * agente. O LLM entra por último e sobre dados já estruturados; se ele falhar,
 * o snapshot fica gravado do mesmo jeito e o painel ainda mostra o que mudou.
 */
import { connect } from "node:net";
import { config } from "../config.ts";
import { migrate } from "../db/migrate.ts";
import { pool, q } from "../db/client.ts";
import { collectJira } from "../core/briefing/jira.ts";
import { collectGitlab } from "../core/briefing/gitlab.ts";
import { computeDeltas } from "../core/briefing/diff.ts";
import {
  openSnapshot, previousSnapshot, saveJira, saveGitlab, herdarEstadoAnterior,
  saveDeltas, saveReport, closeSnapshot, herdarFonte, type Delta,
} from "../core/briefing/persist.ts";
import { runAgent } from "../core/briefing/agente.ts";
import { montarDossie } from "../core/briefing/dossie.ts";
import { lerMapaBriefing } from "../core/briefing/mapa.ts";
import { lerMapaChamados } from "../core/chamados/mapeamento.ts";
import { jiraApi } from "../core/chamados/jira-api.ts";
import { pastaDaMissao } from "../core/motores/ambiente.ts";

type Kind = "daily" | "weekly";
let travaConexao: import("pg").PoolClient | null = null;
let snapAberto: string | null = null;

const argv = process.argv.slice(2);
const kind: Kind = argv.includes("weekly") ? "weekly" : "daily";
const dryRun = argv.includes("--dry-run");
const only = (argv.find((a) => a.startsWith("--only="))?.split("=")[1] ?? "").split(",").filter(Boolean);
const dataArg = argv.find((a) => a.startsWith("--date="))?.split("=")[1];

const roda = (etapa: string) => only.length === 0 || only.includes(etapa);
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

/** Data de referência local (não UTC): às 07:30 -03:00 o UTC já virou o dia. */
function hojeLocal(): string {
  const agora = new Date();
  return new Date(agora.getTime() - agora.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/** Sonda TCP simples — mesma verdade de campo do vpn-check.sh do plantão. */
function vpnUp(alvo: string, timeoutSec: number): Promise<boolean> {
  const [host, port] = alvo.split(":");
  return new Promise((resolve) => {
    const sock = connect({ host, port: Number(port) });
    const fim = (v: boolean) => { sock.destroy(); resolve(v); };
    sock.setTimeout(timeoutSec * 1000);
    sock.once("connect", () => fim(true));
    sock.once("timeout", () => fim(false));
    sock.once("error", () => fim(false));
  });
}

function semanaDe(refDate: string): { de: string; ate: string } {
  const fim = new Date(`${refDate}T12:00:00Z`);
  const diaSemana = fim.getUTCDay();           // 0=dom .. 5=sex
  const inicio = new Date(fim);
  inicio.setUTCDate(fim.getUTCDate() - ((diaSemana + 6) % 7));  // segunda da semana
  return { de: inicio.toISOString().slice(0, 10), ate: refDate };
}

async function main(): Promise<number> {
  if (config.paused) {
    log("PAUSED existe no diretório do projeto — nada a fazer.");
    return 0;
  }

  const pasta = pastaDaMissao();
  const m = lerMapaBriefing(pasta);
  if (!m) { log("o pacote não declara briefing: (bloco briefing: no .atlas/pacote.yaml)"); return 0; }
  const chamados = lerMapaChamados(pasta);
  const api = chamados?.api ? jiraApi(chamados) : null;
  const urlChamado = (k: string) => (chamados?.url ?? "{chave}").replace("{chave}", k);
  const { doPacote } = await import("../core/pacote.ts");
  const provedor = doPacote.provedoresCI().find((p) => p.id === m.gitlab.provedor) ?? null;

  // Uma rodada por vez de cada tipo (o horário agendado e o "rodar agora"): trava de sessão numa conexão dedicada,
  // segura até o fim (uma conexão do pool voltaria ociosa e fecharia, soltando a trava no meio da rodada).
  travaConexao = await pool.connect();
  const ok = (await travaConexao.query(`SELECT pg_try_advisory_lock(hashtext($1)) AS ok`, [`atlas-briefing-${kind}`])).rows[0]?.ok;
  if (!ok) { log("já há uma rodada deste briefing em andamento; esta sai sem rodar."); return 0; }

  const refDate = dataArg ?? hojeLocal();
  log(`atlas ${kind} · ref_date=${refDate}${dryRun ? " · DRY-RUN" : ""}${only.length ? ` · only=${only}` : ""}`);

  await migrate();

  // GitLab e Grafana são internos; o Jira é cloud e funciona sem VPN. Sem VPN o
  // run NÃO aborta: coleta o que dá e marca o snapshot como parcial.
  const vpn = m.rede.sonda ? await vpnUp(m.rede.sonda, m.rede.timeout) : true;
  log(`rede interna (${m.rede.sonda ?? "sem sonda"}):`, vpn ? "alcançável" : "INALCANÇÁVEL");
  if (!vpn && m.rede.obrigatoria) {
    log("briefing.rede.obrigatoria e a rede interna não responde: abortando.");
    return 2;
  }

  const snap = dryRun ? { id: "dry-run", started_at: new Date().toISOString() } : await openSnapshot(kind, refDate);
  if (!dryRun) snapAberto = snap.id;
  // Cada tipo compara contra o anterior do MESMO tipo: um weekly comparado com o
  // diário de ontem veria a fila inteira como "nova" toda sexta.
  const anterior = dryRun ? null : await previousSnapshot(kind, refDate);
  const sinceIso = anterior?.started_at ? new Date(anterior.started_at).toISOString() : null;
  log(`snapshot=${snap.id} · base de comparação=${anterior ? `${anterior.ref_date} (#${anterior.id})` : "nenhuma (primeiro run)"}`);

  const degraded: Record<string, string> = {};
  const t0 = Date.now();

  // ---- 1. Coleta
  const jira = roda("jira") && api
    ? await collectJira({ api, mapa: m, url: urlChamado }, sinceIso)
    : { ok: false, reason: api ? "pulado por --only" : "o pacote não declara chamados.api", issues: [] };
  if (roda("jira")) {
    log(`jira: ${jira.ok ? `${jira.issues.length} chamados` : `FALHOU — ${jira.reason}`}`);
    if (!jira.ok) degraded.jira = jira.reason ?? "erro";
  }

  const gitlab = roda("gitlab") && vpn && provedor
    ? await collectGitlab({ provedor, maxDetalhe: m.gitlab.max_detalhe }, sinceIso, { events: kind === "weekly" })
    : { ok: false, reason: !provedor ? `provedor ${m.gitlab.provedor} não declarado na esteira` : vpn ? "pulado por --only" : "vpn-down", items: [], todosObsoletos: 0 };
  if (roda("gitlab")) {
    log(`gitlab: ${gitlab.ok ? `${gitlab.items.length} itens` + (gitlab.todosObsoletos ? ` (${gitlab.todosObsoletos} todos obsoletos descartados)` : "") : `FALHOU — ${gitlab.reason}`}`);
    if (!gitlab.ok) degraded.gitlab = gitlab.reason ?? "erro";
  }

  if (dryRun) {
    console.log(JSON.stringify({ jira: jira.issues, gitlab: gitlab.items }, null, 2));
    return 0;
  }

  await saveJira(snap.id, jira.issues);
  await saveGitlab(snap.id, gitlab.items);
  // Sem isto o snapshot representaria "o que reconsultei" em vez do estado.
  await herdarEstadoAnterior(snap.id, anterior?.id ?? null);
  // Fonte que falhou herda o retrato anterior: nada vira "removido" por causa de uma falha de coleta.
  if (roda("jira") && !jira.ok) log(`jira: ${await herdarFonte(snap.id, anterior?.id ?? null, "jira")} chamados herdados do retrato anterior`);
  if (roda("gitlab") && !gitlab.ok) log(`gitlab: ${await herdarFonte(snap.id, anterior?.id ?? null, "gitlab")} itens herdados do retrato anterior`);

  // ---- 2. Diff determinístico
  let deltas: Delta[] = [];
  if (roda("diff") || only.length === 0) {
    deltas = await computeDeltas(snap.id, anterior?.id ?? null);
    await saveDeltas(snap.id, deltas);
    const porTipo = deltas.reduce<Record<string, number>>((acc, d) => {
      acc[d.change] = (acc[d.change] ?? 0) + 1;
      return acc;
    }, {});
    log(`deltas: ${deltas.length}`, Object.keys(porTipo).length ? JSON.stringify(porTipo) : "");
  }

  // ---- 3. Agente
  if (!roda("agente")) {
    await closeSnapshot(snap.id, { status: Object.keys(degraded).length ? "partial" : "ok", degraded, durationMs: Date.now() - t0 });
    log("agente pulado por --only. Snapshot fechado.");
    return 0;
  }

  const periodo = kind === "weekly" ? semanaDe(refDate) : undefined;
  const dossie = await montarDossie(snap.id, { kind, refDate, degraded, periodo,
                                              todosObsoletos: gitlab.todosObsoletos });
  log(`dossiê montado (${dossie.length} chars). chamando o agente (${kind === "weekly" ? m.modelos.semanal : m.modelos.diario})...`);

  const run = await runAgent({ kind, snapshotId: snap.id, dossie, periodo, m, pasta, api });

  if (!run.ok) {
    log("agente FALHOU:", run.error);
    await closeSnapshot(snap.id, {
      status: "error", degraded, model: run.model, sessionId: run.sessionId,
      costUsd: run.costUsd, tokens: run.tokens, numTurns: run.numTurns,
      durationMs: Date.now() - t0, error: run.error,
    });
    // Os fatos e os deltas continuam gravados: o painel mostra o que mudou
    // mesmo sem a narrativa. Falhar aqui não perde o dia.
    return 1;
  }

  await saveReport(snap.id, kind, {
    resumo: run.report!.resumo,
    markdown: run.report!.markdown,
    riscos: run.report!.riscos,
    itens: run.report!.itens.map((i) => ({
      source: i.source, ref: i.ref, url: i.url, titulo: i.titulo,
      motivo: i.motivo, prioridade: i.prioridade, categoria: i.categoria, esforco: i.esforco,
    })),
  });

  await closeSnapshot(snap.id, {
    status: Object.keys(degraded).length ? "partial" : "ok",
    degraded, model: run.model, sessionId: run.sessionId, costUsd: run.costUsd,
    tokens: run.tokens, numTurns: run.numTurns, durationMs: Date.now() - t0,
  });

  if (run.permissionDenials.length) {
    // Não deveria acontecer: a allowlist só tem as tools read-only do bomdia.
    log(`ATENÇÃO: ${run.permissionDenials.length} tool(s) negada(s) ao agente:`,
        JSON.stringify(run.permissionDenials).slice(0, 400));
  }

  log(`pronto: ${run.report!.itens.length} itens · ${run.numTurns} turnos · ` +
      `US$ ${run.costUsd?.toFixed(4) ?? "?"} · ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log("\n" + run.report!.resumo + "\n");
  return 0;
}

let rc = 0;
try {
  rc = await main();
} catch (err) {
  console.error("erro fatal:", err instanceof Error ? err.stack : err);
  rc = 1;
} finally {
  // Rodada que morreu no meio: o retrato não fica "rodando" para sempre (o painel recusaria o "rodar agora").
  if (rc !== 0 && snapAberto) {
    await pool.query(`UPDATE bom_dia.snapshots SET status='error', finished_at=coalesce(finished_at, now()), error=coalesce(error, 'a rodada terminou com erro') WHERE id=$1 AND finished_at IS NULL`, [snapAberto]).catch(() => {});
  }
  if (travaConexao) { await travaConexao.query(`SELECT pg_advisory_unlock_all()`).catch(() => {}); travaConexao.release(); }
  await pool.end();
}
process.exit(rc);
