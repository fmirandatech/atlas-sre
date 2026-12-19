/**
 * Rotas da Ponte do briefing e das frentes (núcleo desde 17/12/2026; porte de web.ts do pacote legado),
 * no mesmo caminho e formato. "Rodar agora" só toca o gatilho; quem roda é a estação (o .path do systemd).
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { RotaWeb } from "../pacote.ts";
import { q } from "../../db/client.ts";
import { config, TRIGGER_FILE, TRIGGER_FRENTES } from "../../config.ts";

const ok = (corpo: unknown, status = 200) => ({ status, corpo });

async function snapshotPayload(kind: string, refDate: string | null) {
  const snap = refDate
    ? (await q<any>(`SELECT * FROM bom_dia.snapshots WHERE kind=$1 AND ref_date=$2`, [kind, refDate]))[0]
    : (await q<any>(`SELECT * FROM bom_dia.snapshots WHERE kind=$1 AND status IS NOT NULL ORDER BY ref_date DESC, started_at DESC LIMIT 1`, [kind]))[0];

  if (!snap) return { snapshot: null, itens: [], deltas: [], report: null, contagens: null };

  const [itens, deltas, report, contagens] = await Promise.all([
    q<any>(`SELECT * FROM bom_dia.items WHERE snapshot_id=$1 ORDER BY ordem`, [snap.id]),
    q<any>(`SELECT source,ref,titulo,url,change,antes,depois FROM bom_dia.deltas
             WHERE snapshot_id=$1 ORDER BY source, change`, [snap.id]),
    q<any>(`SELECT * FROM bom_dia.reports WHERE snapshot_id=$1`, [snap.id]),
    q<any>(`SELECT
              (SELECT count(*) FROM bom_dia.jira_issues  WHERE snapshot_id=$1) AS jira,
              (SELECT count(*) FROM bom_dia.gitlab_items WHERE snapshot_id=$1) AS gitlab,
              (SELECT count(*) FROM bom_dia.deltas       WHERE snapshot_id=$1) AS deltas`, [snap.id]),
  ]);
  return { snapshot: snap, itens, deltas, report: report[0] ?? null, contagens: contagens[0] };
}

/** Estado do run, deduzido do banco e do arquivo de gatilho (sem chamar systemctl). */
async function estadoDoRun() {
  const [snap] = await q<any>(
    `SELECT id, ref_date::text AS ref_date, started_at, finished_at, status
       FROM bom_dia.snapshots WHERE kind='daily' ORDER BY ref_date DESC, started_at DESC LIMIT 1`);
  const enfileirado = existsSync(TRIGGER_FILE);
  const rodando = !!snap && !snap.finished_at;
  return {
    estado: enfileirado ? "enfileirado" : rodando ? "rodando" : "ocioso",
    concluido_em: snap?.finished_at ?? null,
    iniciado_em: snap?.started_at ?? null,
    ref_date: snap?.ref_date ?? null,
    status: snap?.status ?? null,
  };
}

function gatilho(arq: string, texto: string, anexar = false) {
  mkdirSync(dirname(arq), { recursive: true });
  (anexar ? appendFileSync : writeFileSync)(arq, texto);
}


export function rotasDoBriefing(): Record<string, RotaWeb> {
  return {
    // Briefing (schema bom_dia).
    "GET /api/status-run": async () => ok(await estadoDoRun()),
    "GET /api/hoje": async (url) => ok(await snapshotPayload("daily", url.searchParams.get("date"))),
    "GET /api/semana": async (url) => ok(await snapshotPayload("weekly", url.searchParams.get("date"))),
    "GET /api/historico": async () => ok(await q<any>(
      `SELECT s.id, s.kind, s.ref_date::text AS ref_date, s.status, s.degraded,
              s.cost_usd, s.num_turns, s.model, s.duration_ms, s.error,
              r.resumo,
              (SELECT count(*) FROM bom_dia.items  i WHERE i.snapshot_id=s.id) AS n_itens,
              (SELECT count(*) FROM bom_dia.deltas d WHERE d.snapshot_id=s.id) AS n_deltas
         FROM bom_dia.snapshots s LEFT JOIN bom_dia.reports r ON r.snapshot_id=s.id
        ORDER BY s.ref_date DESC, s.kind LIMIT 400`)),
    "GET /api/custo": async () => ok(await q<any>(
      `SELECT ref_date::text AS dia, kind, model, cost_usd, num_turns, duration_ms, tokens
         FROM bom_dia.snapshots WHERE cost_usd IS NOT NULL ORDER BY ref_date DESC LIMIT 180`)),
    "GET /api/saude": async () => {
      const [row] = await q<any>(
        `SELECT count(*)::int AS total,
                count(*) FILTER (WHERE status='ok')::int AS ok,
                count(*) FILTER (WHERE status='partial')::int AS parciais,
                count(*) FILTER (WHERE status='error')::int AS erros,
                min(ref_date)::text AS primeiro, max(ref_date)::text AS ultimo,
                round(sum(cost_usd)::numeric, 4) AS custo_total
           FROM bom_dia.snapshots`);
      return ok({ ...row, retencao_dias: config.db.retentionDays });
    },
    // Pedido de atualização manual: só toca o gatilho; quem roda é o atlas-trigger.path.
    "POST /api/rodar": async () => {
      const atual = await estadoDoRun();
      // Clicar duas vezes não enfileira dois runs.
      if (atual.estado !== "ocioso") return ok({ ok: false, motivo: `já ${atual.estado}`, ...atual }, 409);
      gatilho(TRIGGER_FILE, `${new Date().toISOString()} painel\n`);
      return ok({ ok: true, estado: "enfileirado" }, 202);
    },
  };
}

export function rotasDasFrentes(): Record<string, RotaWeb> {
  return {
    // Frentes e cobranças: último run (fatos + síntese) e se há atualização pedida.
    "GET /api/frentes": async () => {
      const [r] = await q<any>(
        `SELECT id, criado_em, status, erro, dados, sintese, custo_usd, turnos FROM atlas.frentes_runs
          ORDER BY (status='ok') DESC, id DESC LIMIT 1`);
      const [ultimo] = await q<any>(`SELECT criado_em FROM atlas.frentes_runs ORDER BY id DESC LIMIT 1`);
      return ok({ run: r ?? null, ultimo_em: ultimo?.criado_em ?? null, pedido: existsSync(TRIGGER_FRENTES) });
    },
    "POST /api/frentes/atualizar": async () => {
      gatilho(TRIGGER_FRENTES, `${new Date().toISOString()} painel\n`);
      return ok({ ok: true }, 202);
    },

  };
}
