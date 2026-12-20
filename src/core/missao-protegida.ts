/**
 * Uma rodada de missão nunca derruba o atlas-core: o que lançar vira falha daquela missão, com o motivo
 * na tela (por exemplo, o ambiente do pacote que não carregou). Até a falha ao registrar fica só no log.
 */
export async function protegerRodada(id: number, rodada: () => Promise<void>, aoFalhar: (id: number, motivo: string) => Promise<void>): Promise<void> {
  try { await rodada(); }
  catch (e: any) {
    const motivo = String(e?.message ?? e).slice(0, 1000);
    console.error(`missão ${id}: falhou antes de terminar: ${motivo}`);
    try { await aoFalhar(id, motivo); } catch (e2: any) { console.error(`missão ${id}: não deu para registrar a falha: ${e2?.message ?? e2}`); }
  }
}

/**
 * O que fica de uma missão interrompida: a sessão, para continuar ou assumir depois, e o que ela já gastou.
 * Não mexe no estado: quem interrompeu já o gravou. Custo somado, porque a missão pode ter várias rodadas.
 */
export async function guardarInterrompida(q: <T = any>(sql: string, p?: any[]) => Promise<T[]>, id: number, r: { sessao: string | null; custoUsd: number | null; turnos: number | null }): Promise<void> {
  await q(`UPDATE atlas.missoes SET sessao = coalesce($2, sessao), custo_usd = coalesce(custo_usd, 0) + $3, turnos = coalesce($4, turnos) WHERE id=$1`,
    [id, r.sessao, r.custoUsd ?? 0, r.turnos]);
}
