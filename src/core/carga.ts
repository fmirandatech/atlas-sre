/**
 * Carga da tripulação (plano 9C reduzido): o que cada agente está fazendo, o que espera a pessoa e o
 * que entregou no período, com o custo. Para o tech lead que lidera os agentes. Pura.
 */
export interface CargaAgente { agente: string; andamento: number; esperando: number; concluidas: number; falhadas: number; custo_usd: number }

export function cargaDaTripulacao(
  missoes: { id: number | string; agente: string; estado: string; custo_usd: number | string | null; criada_em: string | Date }[],
  comPermissaoPendente: (number | string)[], dias: number, agora = new Date(),
): CargaAgente[] {
  const desde = agora.getTime() - dias * 86400000;
  const pend = new Set(comPermissaoPendente.map(Number));
  const por = new Map<string, CargaAgente>();
  for (const m of missoes) {
    const viva = ["fila", "rodando", "aguardando"].includes(m.estado);
    const noPeriodo = new Date(m.criada_em).getTime() >= desde;
    if (!viva && !noPeriodo) continue;
    const c = por.get(m.agente) ?? { agente: m.agente, andamento: 0, esperando: 0, concluidas: 0, falhadas: 0, custo_usd: 0 };
    if (viva) c.andamento++;
    if (viva && pend.has(Number(m.id))) c.esperando++;
    if (noPeriodo && m.estado === "concluida") c.concluidas++;
    if (noPeriodo && m.estado === "falhou") c.falhadas++;
    if (noPeriodo) c.custo_usd = Math.round((c.custo_usd + Number(m.custo_usd ?? 0)) * 100) / 100;
    por.set(m.agente, c);
  }
  return [...por.values()].sort((a, b) => b.esperando - a.esperando || b.andamento - a.andamento || b.custo_usd - a.custo_usd);
}
