/**
 * Sinais efêmeros de atividade de uma missão (o agente está pensando, escrevendo ou
 * preparando uma ferramenta). Não vão para atlas.eventos: só para a Ponte, ao vivo,
 * pela mesma transmissão SSE. As missões rodam dentro do atlas-core, então basta um
 * registro em memória. No máximo um sinal por segundo por agente, salvo mudança de fase.
 */
export type FaseAtividade = "pensando" | "escrevendo" | "ferramenta" | "falando";
/** "falando": a fala do agente enquanto ele escreve (bloco = número da fala; texto = o trecho final dela). */
export interface Atividade { missao_id: number; agente: string | null; fase: FaseAtividade; ferramenta: string | null; em: string; bloco?: number; texto?: string }

const ouvintes = new Set<(a: Atividade) => void>();
const ultimo = new Map<string, { chave: string; t: number }>();

export function ouvirAtividade(f: (a: Atividade) => void): () => void {
  ouvintes.add(f);
  return () => ouvintes.delete(f);
}

/** Decide se o sinal sai agora. Pura (relógio injetado), testada. */
export function deveEmitir(anterior: { chave: string; t: number } | undefined, chave: string, agora: number, intervaloMs = 1000): boolean {
  if (!anterior) return true;
  return anterior.chave !== chave || agora - anterior.t >= intervaloMs;
}

export function sinalizar(missao: number, fase: FaseAtividade, ferramenta: string | null = null, agente: string | null = null): void {
  const k = `${missao}|${agente ?? ""}`, chave = `${fase}|${ferramenta ?? ""}`, agora = Date.now();
  if (!deveEmitir(ultimo.get(k), chave, agora)) return;
  ultimo.set(k, { chave, t: agora });
  const a: Atividade = { missao_id: missao, agente, fase, ferramenta, em: new Date(agora).toISOString() };
  for (const f of ouvintes) { try { f(a); } catch { /* um ouvinte com problema não para os outros */ } }
}

export function esquecerMissao(missao: number): void {
  for (const k of ultimo.keys()) if (k.startsWith(`${missao}|`)) ultimo.delete(k);
  for (const k of ultimaFala.keys()) if (k.startsWith(`${missao}|`)) ultimaFala.delete(k);
}

// ---- fala ao vivo (balão de diálogo da missão) ------------------------------------------------
const ultimaFala = new Map<string, { chave: string; t: number }>();
export const MAX_FALA = 600;

/**
 * A fala do agente enquanto ele escreve: o texto acumulado do bloco atual (só o final), no máximo
 * um sinal a cada 250 ms por agente; fala nova (outro bloco) sai na hora. Não grava nada: a fala
 * completa continua chegando pelo evento "texto".
 */
export function falar(missao: number, agente: string | null, bloco: number, texto: string, agoraMs = Date.now()): boolean {
  const k = `${missao}|${agente ?? ""}`;
  if (!deveEmitir(ultimaFala.get(k), String(bloco), agoraMs, 250)) return false;
  ultimaFala.set(k, { chave: String(bloco), t: agoraMs });
  ultimo.delete(k);   // o próximo sinal de fase (ferramenta, pensando) sai na hora, depois da fala
  const a: Atividade = { missao_id: missao, agente, fase: "falando", ferramenta: null, em: new Date(agoraMs).toISOString(), bloco, texto: texto.slice(-MAX_FALA) };
  for (const f of ouvintes) { try { f(a); } catch { /* um ouvinte com problema não para os outros */ } }
  return true;
}
