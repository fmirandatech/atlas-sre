/** Textos das entregas da tripulação (cópias de trabalho com branch e MR). Puras. */
export function rotuloDaEntrega(c: { mr: { numero: number; estado: string } | null; pendente: boolean; ramo: string | null }): string {
  if (c.mr) return `MR !${c.mr.numero} ${c.mr.estado === "aberto" ? "aberto, esperando a sua revisão" : c.mr.estado}`;
  return `branch ${c.ramo ?? "?"}, ${c.pendente ? "com mudanças ainda não commitadas" : "ainda sem MR"}`;
}
/** Cópia esquecida: 7 dias ou mais. */
export const velha = (dias: number | null | undefined) => typeof dias === "number" && dias >= 7;
