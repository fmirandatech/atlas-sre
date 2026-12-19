/**
 * Links de chamado sem endereço fixo: o pacote diz o modelo da URL e os prefixos de chave
 * (vem do /sobre). Sem pacote com rastreador, a chave aparece sem link.
 */
export interface CfgChamados { url_modelo: string; prefixos: string[] }

let cfg: CfgChamados | null = null;

export function definirChamados(c: CfgChamados | null | undefined): void { cfg = c ?? null; }

/** Link para a chave, ou null quando o pacote não tem rastreador. */
export function linkChamado(chave: string | null | undefined): string | null {
  if (!cfg || !chave) return null;
  return cfg.url_modelo.replace("{chave}", encodeURIComponent(chave));
}

/** Chaves de chamado citadas num texto, só dos prefixos do pacote (ex.: "OPS-123"). */
export function chavesEm(texto: string): string[] {
  if (!cfg || cfg.prefixos.length === 0) return [];
  const re = new RegExp(`\\b(?:${cfg.prefixos.map((p) => p.replace(/[^A-Z0-9]/gi, "")).join("|")})-\\d{3,7}\\b`, "g");
  return [...new Set(texto.match(re) ?? [])];
}
