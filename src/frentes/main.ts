#!/usr/bin/env node
/**
 * Frentes e cobranças (núcleo desde 17/12/2026; porte do pacote legado), configuradas pelo bloco frentes:
 * do .atlas/pacote.yaml da instância (ATLAS_PACOTE).
 *
 *   node src/frentes/main.ts              # coleta + síntese, grava atlas.frentes_runs
 *   node src/frentes/main.ts --sem-llm    # só a parte determinística
 *
 * Só leitura no sistema de chamados, no GitLab (retrato do briefing) e no diário. Os rascunhos de
 * cobrança são para o operador enviar: nada é postado.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { config, TRIGGER_FRENTES } from "../config.ts";
import { pool, q } from "../db/client.ts";
import { migrate } from "../db/migrate.ts";
import { coletar } from "../core/frentes/coletar.ts";
import { sintetizar } from "../core/frentes/sintese.ts";
import { lerMapaFrentes } from "../core/briefing/mapa.ts";
import { lerMapaChamados } from "../core/chamados/mapeamento.ts";
import { jiraApi } from "../core/chamados/jira-api.ts";
import { pastaDaMissao } from "../core/motores/ambiente.ts";

let trava: import("pg").PoolClient | null = null;
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function main(): Promise<number> {
  if (config.paused) { log("PAUSED presente."); return 0; }
  rmSync(TRIGGER_FRENTES, { force: true });
  const pasta = pastaDaMissao();
  const m = lerMapaFrentes(pasta);
  if (!m) { log("o pacote não declara frentes: (bloco frentes: no .atlas/pacote.yaml)"); return 0; }
  const chamados = lerMapaChamados(pasta);
  if (!chamados?.api) { log("as frentes precisam de chamados.api no .atlas/pacote.yaml"); return 1; }
  // Trava de sessão numa conexão dedicada, segura até o fim (antes do migrate: DDL concorrente também é evitado).
  trava = await pool.connect();
  if (!(await trava.query(`SELECT pg_try_advisory_lock(hashtext('atlas-frentes')) AS ok`)).rows[0]?.ok) { log("já há uma rodada das frentes em andamento; esta sai sem rodar."); return 0; }
  await migrate();
  const { diarioDoPacote, notaDoChamado } = await import("../core/diario/gravar.ts");
  const dia = await diarioDoPacote();
  const api = jiraApi(chamados);
  const d = await coletar({ api, chamados, mapa: m, sessoes: dia ? join(dia.mapa.raiz, dia.mapa.sessoes) : null, prefixos: m.prefixos ?? chamados.prefixos }, m.cobranca_dias);
  log(`frentes: ${d.frentes.length} (${d.contagem.chamados} chamados, ${d.contagem.mrs} MRs, ${d.contagem.sessoes} sessões) · cobranças: ${d.cobrancas.length}`);

  const [{ id }] = await q<any>(`INSERT INTO atlas.frentes_runs (status, dados) VALUES ('parcial', $1) RETURNING id`, [d]);
  if (process.argv.includes("--sem-llm")) return 0;

  const s = await sintetizar(d.frentes, d.cobrancas, { m, pasta, api, nota: (k) => (dia ? notaDoChamado(dia.mapa, k) : null) });
  await q(`UPDATE atlas.frentes_runs SET status=$2, erro=$3, sintese=$4, modelo=$5, custo_usd=$6, turnos=$7 WHERE id=$1`,
    [id, s.ok ? "ok" : "parcial", s.ok ? null : s.erro, s.ok ? s.sintese : null, s.modelo ?? null, s.custo ?? null, s.turnos ?? null]);
  log(s.ok ? `síntese ok · US$ ${Number(s.custo ?? 0).toFixed(3)} · ${s.turnos} turnos` : `síntese falhou: ${s.erro}`);
  if (s.ok) log(s.sintese.panorama);
  await q(`DELETE FROM atlas.frentes_runs WHERE criado_em < now() - interval '90 days'`);
  return 0;
}

if (import.meta.filename === process.argv[1]) {
  const code = await main().catch((e) => { console.error(e); return 1; });
  if (trava) { await trava.query(`SELECT pg_advisory_unlock_all()`).catch(() => {}); trava.release(); }
  await pool.end();
  process.exit(code);
}
