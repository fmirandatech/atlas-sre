/**
 * Contagens do pacote: a ÚNICA leitura que a Ponte de outro pacote pode fazer neste core.
 * Só números, nunca título, alvo ou texto (isolamento entre pacotes).
 */
import { q } from "../db/client.ts";

export const CHAVES_CONTAGENS = ["aguardando", "rodando", "concluidas_24h"] as const;
export type Contagens = Record<(typeof CHAVES_CONTAGENS)[number], number>;

export async function contar(): Promise<Contagens> {
  const [r] = await q<{ aguardando: number; rodando: number; concluidas_24h: number }>(
    `SELECT
       (SELECT count(*)::int FROM atlas.aprovacoes WHERE estado = 'pendente') AS aguardando,
       (SELECT count(*)::int FROM atlas.missoes WHERE estado = 'rodando') AS rodando,
       (SELECT count(*)::int FROM atlas.missoes WHERE estado = 'concluida' AND terminada_em > now() - interval '24 hours') AS concluidas_24h`,
  );
  return { aguardando: Number(r?.aguardando ?? 0), rodando: Number(r?.rodando ?? 0), concluidas_24h: Number(r?.concluidas_24h ?? 0) };
}
