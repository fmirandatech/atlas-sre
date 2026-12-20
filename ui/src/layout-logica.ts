/**
 * Regras de layout da Ponte, sem React nem DOM: em que faixa de largura estamos, quais
 * estações ficam na barra inferior do celular, quantas colunas cabem e como manter um
 * popover dentro da tela. Os cortes aqui são os mesmos do CSS (só min-width).
 */

/** Faixas de largura: celular, tablet, PC, tela larga e ultrawide. */
export type Faixa = "tel" | "tab" | "mesa" | "larga" | "ultra";

/** Onde cada faixa começa, em px. Os únicos valores aceitos em @media de largura. */
export const CORTES = { tab: 600, mesa: 1200, larga: 1920, ultra: 2560 } as const;

export function faixaDaLargura(px: number): Faixa {
  if (px >= CORTES.ultra) return "ultra";
  if (px >= CORTES.larga) return "larga";
  if (px >= CORTES.mesa) return "mesa";
  if (px >= CORTES.tab) return "tab";
  return "tel";
}

/** Estações preferidas na barra inferior do celular, nesta ordem. */
export const ATALHOS_PREFERIDOS = ["ponte", "missoes", "tripulacao", "alertas"];

export interface EstacaoDaBarra { id: string; requer?: string }

/**
 * Atalhos da barra inferior: as preferidas que estão liberadas; uma que não está (falta o
 * recurso) cede a vaga à próxima estação liberada, na ordem da lista. `mais` são as outras
 * liberadas; se não sobrar nenhuma, são todas, para o botão "mais" nunca abrir vazio.
 */
export function atalhosDaBarra<T extends EstacaoDaBarra>(estacoes: T[], recursos: string[], vagas = 4, preferidos = ATALHOS_PREFERIDOS): { fixos: T[]; mais: T[] } {
  const liberadas = estacoes.filter((e) => !e.requer || recursos.includes(e.requer));
  const escolhidas = new Set<T>();
  for (const id of preferidos) {
    const e = liberadas.find((x) => x.id === id);
    if (e && escolhidas.size < vagas) escolhidas.add(e);
  }
  for (const e of liberadas) {
    if (escolhidas.size >= vagas) break;
    escolhidas.add(e);
  }
  const fixos = liberadas.filter((e) => escolhidas.has(e));
  const resto = liberadas.filter((e) => !escolhidas.has(e));
  return { fixos, mais: resto.length ? resto : liberadas };
}

/** Quantas colunas de largura mínima `min` (com `vao` entre elas) cabem em `largura`, entre 1 e `max`. */
export function colunasPara(largura: number, min: number, max: number, vao = 0): number {
  if (!(largura > 0) || !(min > 0)) return 1;
  const n = Math.floor((largura + vao) / (min + vao));
  return Math.max(1, Math.min(max, n));
}

/** Quem está lendo está no fim da conversa (com uma folga)? Só então a tela acompanha o que chega. */
export function noFim(c: { scrollTop: number; scrollHeight: number; clientHeight: number }, folga = 80): boolean {
  return c.scrollHeight - c.scrollTop - c.clientHeight <= folga;
}

/**
 * A conversa continua presa ao fim depois deste evento de rolagem? Só subir solta: com duas mensagens juntas, o
 * evento da primeira chega quando a segunda já cresceu a página, e estar longe do fim não quer dizer que a pessoa saiu dele.
 */
export function acompanhaConversa(antes: boolean, topoAntes: number, c: { scrollTop: number; scrollHeight: number; clientHeight: number }): boolean {
  return noFim(c) || (antes && c.scrollTop >= topoAntes);
}

export interface Retangulo { left: number; top: number; width: number; height: number }

/**
 * Posição de um popover para ficar inteiro na tela, com `margem` de folga nas bordas.
 * Maior que a tela: encosta na margem, e maxWidth/maxHeight dizem até onde pode ir.
 */
export function clampPopover(r: Retangulo, tela: { width: number; height: number }, margem = 8): { left: number; top: number; maxWidth: number; maxHeight: number } {
  const maxWidth = Math.max(0, tela.width - 2 * margem);
  const maxHeight = Math.max(0, tela.height - 2 * margem);
  const w = Math.min(r.width, maxWidth), h = Math.min(r.height, maxHeight);
  const left = Math.max(margem, Math.min(r.left, tela.width - margem - w));
  // Alto demais para caber embaixo: se ainda há espaço útil abaixo do botão, fica ali e encolhe
  // (com rolagem), em vez de subir por cima do botão que o abriu.
  const embaixo = tela.height - margem - r.top;
  if (r.height > embaixo && r.top >= margem && embaixo >= 160) return { left, top: r.top, maxWidth, maxHeight: embaixo };
  const top = Math.max(margem, Math.min(r.top, tela.height - margem - h));
  return { left, top, maxWidth, maxHeight };
}

/** O teclado do celular está aberto? A área visível (visualViewport) encolheu mais de um quarto da janela. Pura. */
export function tecladoAberto(alturaVisivel: number, alturaJanela: number): boolean {
  return alturaJanela > 0 && alturaVisivel < alturaJanela * 0.75;
}

/**
 * Esc que fecha uma camada (popover, folha "mais"): marca o evento como tratado e para a propagação,
 * para a mesma tecla não interromper a missão nem subir de nível no mapa. Devolve se era Esc. Pura.
 */
export function consumirEsc(e: { key: string; preventDefault(): void; stopPropagation(): void }): boolean {
  if (e.key !== "Escape") return false;
  e.preventDefault(); e.stopPropagation();
  return true;
}

/**
 * A altura de referência para saber se o teclado abriu: a maior área visível vista nesta largura.
 * No Android (interactive-widget=resizes-content) a janela encolhe junto com o teclado, então
 * comparar com innerHeight não serve. Girar o aparelho (outra largura) recomeça a conta. Pura.
 */
export function alturaDeReferencia(r: { largura: number; altura: number } | null, largura: number, visivel: number): { largura: number; altura: number } {
  if (!r || r.largura !== largura) return { largura, altura: visivel };
  return { largura, altura: Math.max(r.altura, visivel) };
}
