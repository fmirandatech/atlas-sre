/**
 * Leitura dos alertas do Grafana pelo núcleo: o Alertmanager do Grafana (só leitura, token do pacote),
 * agrupado pelo mapa e gravado em atlas.alertas_grafana. O que sumiu da leitura vira "resolvido",
 * mas só depois de uma leitura que deu certo. O atlas-core repete a cada 5 minutos.
 */
import { agruparAlertas, casaRegra, type GrupoAlerta } from "./agrupar.ts";
import type { MapaAlertas } from "./mapa.ts";

type Q = (sql: string, p?: unknown[]) => Promise<any>;

export async function lerAlertas(m: MapaAlertas): Promise<GrupoAlerta[]> {
  const { readEnvFile } = await import("../../config.ts");
  const token = readEnvFile(m.grafana.credencial.arquivo)[m.grafana.credencial.token];
  if (!token) throw new Error(`o token do Grafana não está em ${m.grafana.credencial.arquivo}`);
  const r = await fetch(`${m.grafana.url}/api/alertmanager/grafana/api/v2/alerts?active=true&silenced=true&inhibited=false`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(20_000), redirect: "error",
  });
  if (!r.ok) throw new Error(`Grafana respondeu HTTP ${r.status} na leitura dos alertas`);
  const brutos = await r.json();
  if (!Array.isArray(brutos)) throw new Error("o Grafana não devolveu a lista de alertas");
  // Prova de vida: uma leitura vazia por falha (reinício, proxy, permissão) não pode resolver tudo.
  if (m.batimento && !brutos.some((a: any) => (a?.status?.state ?? "active") !== "unprocessed" && casaRegra(m.batimento, a?.labels ?? {}))) {
    throw new Error("leitura sem o batimento do Grafana (reinício, proxy ou permissão?)");
  }
  return agruparAlertas(m, brutos);
}

/** Grava os grupos (upsert) e marca como resolvido o que não veio (porte do legado). */
export async function gravarAlertas(q: Q, grupos: GrupoAlerta[]): Promise<{ disparando: number; resolvidos: number }> {
  for (const g of grupos) {
    await q(
      `INSERT INTO atlas.alertas_grafana (chave, dados, severidade, ambiente, cluster, desde, status, ultima_vez)
       VALUES ($1,$2,$3,$4,$5,$6,'disparando',now())
       ON CONFLICT (chave) DO UPDATE SET dados=EXCLUDED.dados, severidade=EXCLUDED.severidade, ambiente=EXCLUDED.ambiente,
         cluster=EXCLUDED.cluster, ultima_vez=now(),
         desde=CASE WHEN atlas.alertas_grafana.status='resolvido' THEN EXCLUDED.desde ELSE atlas.alertas_grafana.desde END,
         chamado_key=CASE WHEN atlas.alertas_grafana.status='resolvido' THEN NULL ELSE atlas.alertas_grafana.chamado_key END,
         chamado_em=CASE WHEN atlas.alertas_grafana.status='resolvido' THEN NULL ELSE atlas.alertas_grafana.chamado_em END,
         status='disparando', resolvido_em=NULL`,
      [g.chave, g, g.severidade, g.ambiente, g.cluster, g.desde]);
  }
  const r = await q(
    `UPDATE atlas.alertas_grafana SET status='resolvido', resolvido_em=now()
      WHERE status='disparando' AND NOT (chave = ANY($1)) RETURNING chave`, [grupos.map((g) => g.chave)]);
  return { disparando: grupos.length, resolvidos: (r?.rows ?? r ?? []).length };
}

/** Uma rodada: lê e, só se a leitura deu certo, grava. Registra o resultado da leitura. Nunca lança. */
export async function cicloDeAlertas(m: MapaAlertas, q: Q): Promise<{ ok: boolean; disparando?: number; resolvidos?: number; erro?: string }> {
  let r: { ok: boolean; disparando?: number; resolvidos?: number; erro?: string };
  try {
    const grupos = await lerAlertas(m);
    try { r = { ok: true, ...(await gravarAlertas(q, grupos)) }; }
    catch (e: any) { r = { ok: false, erro: `gravar: ${String(e?.message ?? e).slice(0, 200)}` }; }
  } catch (e: any) { r = { ok: false, erro: String(e?.message ?? e).slice(0, 200) }; }
  await q(`INSERT INTO atlas.alertas_grafana_leitura (id, em, ok, erro, ultima_ok) VALUES (1, now(), $1, $2, CASE WHEN $1 THEN now() END)
           ON CONFLICT (id) DO UPDATE SET em=now(), ok=$1, erro=$2, ultima_ok=CASE WHEN $1 THEN now() ELSE atlas.alertas_grafana_leitura.ultima_ok END`,
    [r.ok, r.erro ?? null]).catch(() => {});
  return r;
}

/** O laço do atlas-core: primeira leitura 20 s depois de subir, depois a cada 5 minutos. */
export function vigiarAlertas(m: MapaAlertas, q: Q, log: (s: string) => void = console.log): NodeJS.Timeout {
  let emAndamento = false;
  const rodar = async () => {
    if (emAndamento) return;   // a anterior ainda não terminou: não sobrepõe (um retrato velho não pode vencer o novo)
    emAndamento = true;
    const r = await cicloDeAlertas(m, q).finally(() => { emAndamento = false; });
    log(r.ok ? `alertas do Grafana: ${r.disparando} disparando, ${r.resolvidos} resolvidos agora` : `alertas do Grafana: leitura falhou (${r.erro}); nada foi marcado como resolvido`);
  };
  setTimeout(() => { void rodar(); }, 20_000).unref();
  const t = setInterval(() => { void rodar(); }, 5 * 60_000);
  t.unref();
  return t;
}
