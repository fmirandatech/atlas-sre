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
