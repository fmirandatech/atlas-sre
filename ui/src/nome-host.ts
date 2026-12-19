/**
 * Leitura de convenção de nome de host. O núcleo não conhece convenção nenhuma:
 * cada ambiente tem a sua, e ela virá declarada no pacote (plano de conversão).
 * Até lá, nenhum host é descrito pelo nome.
 */
export type ClasseNome = "prod" | "nao-prod";
export interface NomeHost { classe: ClasseNome | null }

/** Há convenção de nomes declarada? Enquanto não houver, a Ponte não mostra selo nem texto de convenção. */
export const temConvencao = false;

export function lerNomeHost(_hostname: string): NomeHost | null { return null; }
export function descreverNome(_hostname: string): string | null { return null; }
