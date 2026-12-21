/**
 * Eventos de missão (a "transmissão"). Formato único do Atlas, igual para todo
 * motor: o painel não precisa saber se quem rodou foi o Claude ou outro modelo.
 *
 * Gravar em atlas.eventos dispara NOTIFY atlas_eventos (trigger no schema); o
 * atlas-core escuta e repassa ao painel por SSE.
 */
export type TipoEvento =
  | "texto"        // o agente escreveu (delta ou bloco)
  | "ferramenta"   // chamou uma ferramenta: {nome, entrada}
  | "resultado"    // resultado da ferramenta, resumido: {nome, resumo, erro?}
  | "subagente"    // um subagente do time começou ou terminou: {nome, fase}
  | "aprovacao"    // pedido ou decisão do portão: {id, estado, resumo, host?, comando?}
  | "intervencao"  // o operador falou no meio da missão: {texto}
  | "pedido"       // pedido de missão entre pacotes: {sentido: enviado|recebido, agente, modo, aprovacao, ...}
  | "estado"       // mudança de estado da missão: {de, para, motivo?}
  | "custo"        // custo e turnos acumulados: {custo_usd, turnos}
  | "erro";        // {mensagem}

import { contaAtual } from "./conta-atual.ts";

export type Consulta = <T = any>(sql: string, params?: any[]) => Promise<T[]>;

/** Resumo curto de qualquer valor, para não encher a transmissão com JSON enorme. */
export function resumir(v: unknown, max = 600): string {
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > max ? s.slice(0, max) + `… (+${s.length - max})` : s;
}

export async function registrarEvento(
  q: Consulta, missaoId: number, tipo: TipoEvento, dados: Record<string, unknown>, agente: string | null = null,
): Promise<void> {
  await q(`INSERT INTO atlas.eventos (missao_id, tipo, agente, dados, conta) VALUES ($1,$2,$3,$4,$5)`, [missaoId, tipo, agente, dados, contaAtual()]);
}
