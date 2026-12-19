/** Gravação dos fatos coletados e da saída do agente. */
import { q, one } from "../../db/client.ts";
import type { JiraIssue } from "./jira.ts";
import type { GitlabItem } from "./gitlab.ts";

export type Snapshot = { id: string; kind: string; ref_date: string; started_at: string };

/**
 * Abre o snapshot do dia. Rodar de novo no mesmo dia REAPROVEITA a linha (e o
 * CASCADE limpa as filhas), para que um rerun corrija o briefing em vez de criar
 * um segundo concorrente — o UNIQUE (kind, ref_date) é o que garante isso.
 */
export async function openSnapshot(kind: "daily" | "weekly", refDate: string): Promise<Snapshot> {
  const existente = await one<{ id: string }>(
    `SELECT id FROM bom_dia.snapshots WHERE kind=$1 AND ref_date=$2`, [kind, refDate],
  );
  if (existente) {
    await q(`DELETE FROM bom_dia.jira_issues  WHERE snapshot_id=$1`, [existente.id]);
    await q(`DELETE FROM bom_dia.gitlab_items WHERE snapshot_id=$1`, [existente.id]);
    await q(`DELETE FROM bom_dia.deltas       WHERE snapshot_id=$1`, [existente.id]);
    await q(`DELETE FROM bom_dia.items        WHERE snapshot_id=$1`, [existente.id]);
    await q(`DELETE FROM bom_dia.reports      WHERE snapshot_id=$1`, [existente.id]);
    const s = await one<Snapshot>(
      `UPDATE bom_dia.snapshots
          SET started_at=now(), finished_at=NULL, status=NULL, degraded='{}'::jsonb, error=NULL
        WHERE id=$1 RETURNING id, kind, ref_date::text, started_at`, [existente.id],
    );
    return s!;
  }
  const s = await one<Snapshot>(
    `INSERT INTO bom_dia.snapshots (kind, ref_date) VALUES ($1,$2)
     RETURNING id, kind, ref_date::text, started_at`, [kind, refDate],
  );
  return s!;
}

/** O snapshot diário imediatamente anterior — a base de comparação do diff. */
export async function previousSnapshot(kind: "daily" | "weekly", refDate: string) {
  return one<{ id: string; ref_date: string; started_at: string }>(
    `SELECT id, ref_date::text, started_at::text
       FROM bom_dia.snapshots
      WHERE kind=$1 AND ref_date < $2 AND status IN ('ok','partial')
      ORDER BY ref_date DESC LIMIT 1`,
    [kind, refDate],
  );
}

export async function saveJira(snapshotId: string, issues: JiraIssue[]): Promise<void> {
  for (const i of issues) {
    await q(
      `INSERT INTO bom_dia.jira_issues
        (snapshot_id,key,origem,summary,status,status_category,priority,project,issuetype,
         assignee,reporter,labels,epic_key,blocked_by,created_at,updated_at,last_comment,
         mentioned_me,url,raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       ON CONFLICT (snapshot_id,key,origem) DO NOTHING`,
      [snapshotId, i.key, i.origem, i.summary, i.status, i.status_category, i.priority,
       i.project, i.issuetype, i.assignee, i.reporter, i.labels, i.epic_key,
       JSON.stringify(i.blocked_by), i.created_at, i.updated_at,
       i.last_comment ? JSON.stringify(i.last_comment) : null,
       i.mentioned_me, i.url, JSON.stringify(i.raw)],
    );
  }
}

export async function saveGitlab(snapshotId: string, items: GitlabItem[]): Promise<void> {
  for (const g of items) {
    await q(
      `INSERT INTO bom_dia.gitlab_items
        (snapshot_id,kind,ext_id,project_path,title,state,action_name,target_state,papel,author,
         assignee,reviewers,approved,has_conflicts,pipeline_status,notes_count,last_note,created_at,
         updated_at,url,raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (snapshot_id,kind,ext_id) DO NOTHING`,
      [snapshotId, g.kind, g.ext_id, g.project_path, g.title, g.state, g.action_name,
       g.target_state, g.papel, g.author, g.assignee, g.reviewers, g.approved, g.has_conflicts,
       g.pipeline_status, g.notes_count, g.last_note ? JSON.stringify(g.last_note) : null,
       g.created_at, g.updated_at, g.url, JSON.stringify(g.raw)],
    );
  }
}

export type Delta = {
  source: "jira" | "gitlab" | "grafana";
  ref: string;
  titulo?: string | null;
  url?: string | null;
  change: string;
  antes?: unknown;
  depois?: unknown;
};

export async function saveDeltas(snapshotId: string, deltas: Delta[]): Promise<void> {
  for (const d of deltas) {
    await q(
      `INSERT INTO bom_dia.deltas (snapshot_id,source,ref,titulo,url,change,antes,depois)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [snapshotId, d.source, d.ref, d.titulo ?? null, d.url ?? null, d.change,
       d.antes === undefined ? null : JSON.stringify(d.antes),
       d.depois === undefined ? null : JSON.stringify(d.depois)],
    );
  }
}

export type AgentItem = {
  source: string; ref?: string | null; url?: string | null;
  titulo: string; motivo: string; prioridade: string;
  categoria?: string | null; esforco?: string | null;
};

export async function saveReport(
  snapshotId: string,
  kind: string,
  report: { resumo: string; markdown: string; riscos?: unknown; itens: AgentItem[] },
): Promise<void> {
  await q(
    `INSERT INTO bom_dia.reports (snapshot_id,kind,resumo,markdown,riscos)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (snapshot_id) DO UPDATE
       SET resumo=EXCLUDED.resumo, markdown=EXCLUDED.markdown, riscos=EXCLUDED.riscos`,
    [snapshotId, kind, report.resumo, report.markdown,
     report.riscos ? JSON.stringify(report.riscos) : null],
  );
  let ordem = 0;
  for (const it of report.itens) {
    await q(
      `INSERT INTO bom_dia.items (snapshot_id,ordem,source,ref,url,titulo,motivo,prioridade,categoria,esforco)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [snapshotId, ordem++, it.source, it.ref ?? null, it.url ?? null, it.titulo,
       it.motivo, it.prioridade, it.categoria ?? null, it.esforco ?? null],
    );
  }
}

export async function closeSnapshot(
  snapshotId: string,
  fields: {
    status: string; degraded: Record<string, string>; model?: string | null;
    sessionId?: string | null; costUsd?: number | null; tokens?: unknown;
    numTurns?: number | null; durationMs?: number | null; error?: string | null;
  },
): Promise<void> {
  await q(
    `UPDATE bom_dia.snapshots
        SET finished_at=now(), status=$2, degraded=$3, model=$4, session_id=$5,
            cost_usd=$6, tokens=$7, num_turns=$8, duration_ms=$9, error=$10
      WHERE id=$1`,
    [snapshotId, fields.status, JSON.stringify(fields.degraded), fields.model ?? null,
     fields.sessionId ?? null, fields.costUsd ?? null,
     fields.tokens ? JSON.stringify(fields.tokens) : null,
     fields.numTurns ?? null, fields.durationMs ?? null, fields.error ?? null],
  );
}

/**
 * Herda do snapshot anterior os campos que não foram reenriquecidos hoje.
 *
 * Os coletores só buscam comentários/notas dos itens que mudaram desde o último
 * run — sem esse corte, uma fila de 120 chamados viraria 120 requisições toda
 * manhã. O efeito colateral é que os itens estáveis chegariam aqui com
 * last_comment/approved nulos, e aí o snapshot deixaria de representar o ESTADO
 * e passaria a representar "o que eu olhei desta vez".
 *
 * Isso quebrava o diff de duas formas: comentário novo nunca era detectado
 * (comparava um id contra null) e uma MR aprovada ontem aparecia como não
 * aprovada hoje. Herdar o valor anterior é o que mantém os snapshots
 * comparáveis entre si, que é a premissa do histórico inteiro.
 */
export async function herdarEstadoAnterior(snapshotId: string, previousId: string | null): Promise<void> {
  if (!previousId) return;

  await q(
    `UPDATE bom_dia.jira_issues AS hoje
        SET last_comment = COALESCE(hoje.last_comment, ontem.last_comment),
            mentioned_me = hoje.mentioned_me OR ontem.mentioned_me
       FROM bom_dia.jira_issues AS ontem
      WHERE hoje.snapshot_id=$1 AND ontem.snapshot_id=$2
        AND hoje.key = ontem.key
        AND hoje.last_comment IS NULL`,
    [snapshotId, previousId],
  );

  await q(
    `UPDATE bom_dia.gitlab_items AS hoje
        SET last_note       = COALESCE(hoje.last_note, ontem.last_note),
            approved        = COALESCE(hoje.approved, ontem.approved),
            notes_count     = COALESCE(hoje.notes_count, ontem.notes_count),
            pipeline_status = COALESCE(hoje.pipeline_status, ontem.pipeline_status)
       FROM bom_dia.gitlab_items AS ontem
      WHERE hoje.snapshot_id=$1 AND ontem.snapshot_id=$2
        AND hoje.kind = ontem.kind AND hoje.ext_id = ontem.ext_id
        AND (hoje.last_note IS NULL OR hoje.approved IS NULL OR hoje.pipeline_status IS NULL)`,
    [snapshotId, previousId],
  );
}

/**
 * Fonte que falhou nesta rodada (GitLab fora, Jira fora): o retrato herda as linhas dela do anterior.
 * Sem isso, tudo daquela fonte apareceria como "removido" hoje e "novo" amanhã, e as frentes ficariam sem MRs.
 */
export async function herdarFonte(snapshotId: string, previousId: string | null, fonte: "jira" | "gitlab"): Promise<number> {
  if (!previousId) return 0;
  const tabela = fonte === "jira" ? "jira_issues" : "gitlab_items";
  const cols = (await q<{ c: string }>(
    `SELECT quote_ident(column_name) AS c FROM information_schema.columns
      WHERE table_schema='bom_dia' AND table_name=$1 AND column_name NOT IN ('id','snapshot_id') ORDER BY ordinal_position`, [tabela])).map((r) => r.c).join(", ");
  const r = await q(`INSERT INTO bom_dia.${tabela} (snapshot_id, ${cols}) SELECT $1, ${cols} FROM bom_dia.${tabela} WHERE snapshot_id=$2 RETURNING 1`, [snapshotId, previousId]);
  return r.length;
}
