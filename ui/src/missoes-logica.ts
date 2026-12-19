/** Estação Missões: funções puras (testadas). */

const ATIVOS = ["fila", "rodando", "aguardando"];
const ORDEM_ATIVO: Record<string, number> = { aguardando: 0, rodando: 1, fila: 2 };

/** Em andamento (aguardando você primeiro) e recentes (encerradas, mais novas primeiro). */
export function separarMissoes(lista: any[]): { andamento: any[]; recentes: any[] } {
  const andamento = lista.filter((m) => ATIVOS.includes(m.estado))
    .sort((a, b) => (ORDEM_ATIVO[a.estado] ?? 9) - (ORDEM_ATIVO[b.estado] ?? 9) || Number(b.id) - Number(a.id));
  const recentes = lista.filter((m) => !ATIVOS.includes(m.estado)).sort((a, b) => Number(b.id) - Number(a.id));
  return { andamento, recentes };
}

export type FiltroRecentes = "todas" | "concluidas" | "falhas";
export const filtrarRecentes = (lista: any[], f: FiltroRecentes) =>
  f === "todas" ? lista : f === "concluidas" ? lista.filter((m) => m.estado === "concluida") : lista.filter((m) => ["falhou", "cancelada"].includes(m.estado));

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Busca nos chamados por chave ou título, sem acento e sem caixa. */
export function buscarChamados<T extends { key: string; titulo: string }>(lista: T[], termo: string): T[] {
  const t = semAcento(termo.trim());
  if (!t) return lista;
  return lista.filter((c) => semAcento(`${c.key} ${c.titulo}`).includes(t));
}
