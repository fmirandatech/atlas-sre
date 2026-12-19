/** O @ da conversa: onde está o caminho sendo digitado e como encaixar a sugestão escolhida. Puras. */
export interface TokenArroba { inicio: number; q: string }

/** O @ antes do cursor (no começo ou depois de um espaço), sem espaço até o cursor. Senão, null. */
export function tokenArroba(texto: string, cursor: number): TokenArroba | null {
  const antes = texto.slice(0, cursor);
  const m = /(^|\s)@(\S*)$/.exec(antes);
  return m ? { inicio: cursor - m[2].length - 1, q: m[2] } : null;
}

/** Troca o @parcial pelo caminho escolhido. Pasta segue aberta (termina em /); arquivo ganha um espaço. */
export function aplicarCaminho(texto: string, t: TokenArroba, s: { caminho: string; pasta: boolean }): { texto: string; cursor: number } {
  const novo = `@${s.caminho}${s.pasta ? "" : " "}`;
  const fim = t.inicio + 1 + t.q.length;
  return { texto: texto.slice(0, t.inicio) + novo + texto.slice(fim), cursor: t.inicio + novo.length };
}
