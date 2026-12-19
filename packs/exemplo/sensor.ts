#!/usr/bin/env node
/**
 * Estação do pacote de exemplo: mede esta máquina e mantém os findings em dia.
 *  1. grava o host no inventário (atlas.hosts) como não-produção, cluster "local";
 *  2. disco acima de 80% ou load por CPU acima de 1,5 abre um finding (ou atualiza);
 *  3. o que voltou ao normal é resolvido.
 * É o caminho que todo sensor de pacote segue: medir, gravar, deixar o núcleo mostrar.
 *
 *   node packs/exemplo/sensor.ts            # grava
 *   node packs/exemplo/sensor.ts --dry-run  # só mostra
 */
import { q, pool } from "#atlas/db/client.ts";
import { migrate } from "#atlas/db/migrate.ts";
import { MONTAGENS, usoDeDisco, carga, severidade, nomeLocal } from "./medir.ts";

export function candidatos(host: string, discos: ReturnType<typeof usoDeDisco>[], c: ReturnType<typeof carga>) {
  const out = [];
  for (const d of discos) {
    const sev = severidade(d.usado_pct, 80, 90);
    if (sev !== "ok") out.push({ fingerprint: `exemplo:disco:${host}:${d.montagem}`, severity: sev, familia: "disco", titulo: `Disco ${d.montagem} em ${d.usado_pct}% em ${host}`, valor: d.usado_pct, evidencia: d });
  }
  const sevLoad = severidade(c.load5_por_cpu, 1.5, 3);
  if (sevLoad !== "ok") out.push({ fingerprint: `exemplo:load:${host}`, severity: sevLoad, familia: "load", titulo: `Carga ${c.load5_por_cpu} por CPU em ${host}`, valor: c.load5_por_cpu, evidencia: c });
  return out;
}

async function main() {
  const host = nomeLocal();
  const discos = MONTAGENS.map(usoDeDisco), c = carga();
  const cands = candidatos(host, discos, c);
  console.log(JSON.stringify({ host, discos, carga: c, findings: cands.map((x) => x.titulo) }, null, 1));
  if (process.argv.includes("--dry-run")) return;

  await migrate();
  await q(`INSERT INTO atlas.hosts (hostname, ambiente, classe, cluster, papel, grupos, procedencia)
           VALUES ($1,'dev','nao-prod','local','atlas',ARRAY['exemplo'],'exemplo')
           ON CONFLICT (hostname) DO UPDATE SET visto_em=now(), ativo=true`, [host]);
  for (const k of cands) {
    const [atual] = await q<any>(`SELECT id FROM atlas.findings WHERE fingerprint=$1 AND status='aberto'`, [k.fingerprint]);
    if (atual) {
      await q(`UPDATE atlas.findings SET severity=$2, pior_severity=CASE WHEN pior_severity='crit' THEN 'crit' ELSE $2 END,
                 titulo=$3, valor=$4, evidencia=$5, last_seen=now(), ocorrencias=ocorrencias+1, faltas=0 WHERE id=$1`,
        [atual.id, k.severity, k.titulo, k.valor, k.evidencia]);
    } else {
      await q(`INSERT INTO atlas.findings (fingerprint, source, severity, pior_severity, hostname, cluster, classe, familia, titulo, valor, evidencia)
               VALUES ($1,'exemplo',$2,$2,$3,'local','nao-prod',$4,$5,$6,$7)`,
        [k.fingerprint, k.severity, host, k.familia, k.titulo, k.valor, k.evidencia]);
    }
  }
  await q(`UPDATE atlas.findings SET status='resolvido', resolved_at=now()
            WHERE status='aberto' AND source='exemplo' AND NOT (fingerprint = ANY($1))`, [cands.map((k) => k.fingerprint)]);
}

if (import.meta.filename === process.argv[1]) {
  try { await main(); } finally { await pool.end(); }
}
