/**
 * Quem rola a tela: no celular, a página inteira (o puxar para atualizar é do navegador); do tablet
 * em diante, só a área de conteúdo, dentro da moldura parada.
 */
export function rolador(): Element {
  const c = document.querySelector(".conteudo");
  if (c && /auto|scroll/.test(getComputedStyle(c).overflowY)) return c;
  return document.scrollingElement ?? document.documentElement;
}
