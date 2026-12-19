/**
 * Gestos do mapa estelar, sem DOM nem three.js.
 * - Navegar só no clique, e só se o ponteiro andou menos de LIMIAR_ARRASTO px entre apertar e
 *   soltar: no celular, o toque que começa a rolar a página não pode abrir um astro.
 * - No toque não existe "passar o mouse": o primeiro toque num astro mostra os dados dele, o
 *   segundo toque no mesmo astro abre. Mouse e caneta abrem direto, como sempre.
 * - Os textos de ajuda (dica e legenda) falam de toque ou de clique conforme o aparelho.
 */

/** Distância, em px, a partir da qual o gesto conta como arrasto (rolagem) e não como clique. */
export const LIMIAR_ARRASTO = 8;

export interface Ponto { x: number; y: number }

/** O gesto foi um clique? Sem o ponto de início (não vimos o apertar), na dúvida não navega. */
export function foiClique(inicio: Ponto | null, fim: Ponto, limiar = LIMIAR_ARRASTO): boolean {
  if (!inicio) return false;
  return Math.hypot(fim.x - inicio.x, fim.y - inicio.y) < limiar;
}

export type AcaoDoToque = "abrir" | "mostrar" | "esconder" | "nada";

/**
 * O que fazer com um clique ou toque. `mostrado` é a chave do astro cuja dica o toque anterior
 * abriu; `alvo` é a chave do astro sob o dedo (null = espaço vazio); `tipo` é o pointerType.
 * Devolve a ação e o novo `mostrado`.
 */
export function decidirToque(mostrado: string | null, alvo: string | null, tipo: string): { acao: AcaoDoToque; mostrado: string | null } {
  const toque = tipo === "touch";
  if (!alvo) return { acao: toque && mostrado ? "esconder" : "nada", mostrado: null };
  if (!toque || mostrado === alvo) return { acao: "abrir", mostrado: null };
  return { acao: "mostrar", mostrado: alvo };
}

/** Identidade de um astro clicável (o userData do objeto do three.js), ou null se não for clicável. */
export function chaveDoAstro(u: any): string | null {
  if (!u) return null;
  if (u.tipo === "galaxia") return `galaxia:${u.g?.chave}`;
  if (u.tipo === "cluster") return `cluster:${u.c?.cluster}`;
  if (u.tipo === "host") return `host:${u.h?.hostname}`;
  if (u.tipo === "missao") return `missao:${u.missao?.id}`;
  return null;
}

/** O fim da dica de um astro: o que fazer para abri-lo. No mouse, o host não tinha convite e segue sem. */
export function convite(tipo: string, toque: boolean): string {
  if (tipo === "galaxia") return toque ? "toque de novo para entrar" : "clique para entrar";
  if (tipo === "cluster") return toque ? "toque de novo para ver os hosts" : "clique para ver os hosts";
  if (tipo === "host") return toque ? "toque de novo para abrir a ficha" : "";
  if (tipo === "missao") return toque ? "toque de novo para abrir a missão" : "";
  return "";
}

/** A parte da legenda que ensina o gesto, por nível. No toque não há mouse nem Esc (o "voltar" fica no alto). */
export function legendaDoMapa(nivel: "universo" | "galaxia" | "cluster", toque: boolean): string {
  if (toque) {
    if (nivel === "universo") return "toque numa galáxia para ver os dados, e de novo para entrar";
    if (nivel === "galaxia") return "toque num cluster para ver os dados, e de novo para ver os hosts";
    return "toque num host para as medidas, e de novo para abrir a ficha";
  }
  if (nivel === "universo") return "clique numa galáxia para entrar";
  if (nivel === "galaxia") return "clique num cluster para ver os hosts · Esc volta";
  return "passe o mouse num host para as medidas · Esc volta";
}
