/**
 * Popovers da Ponte (seletor de pacote, sino, menus): fecham com toque ou clique fora
 * (pointerdown, que vale para mouse, caneta e dedo) e com Esc, e ficam inteiros na tela.
 *
 * Uso:
 *   const caixa = useRef<HTMLDivElement>(null);
 *   const lista = usePopover<HTMLDivElement>(caixa, aberto, () => setAberto(false));
 *   <div ref={caixa}><button …/>{aberto && <div ref={lista} className="…-lista">…</div>}</div>
 * `caixa` envolve o botão e o popover (toque dentro dela não fecha); `lista` é o popover em
 * si, deslocado (translate) e limitado (max-width/max-height) para não sair da tela.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { clampPopover, consumirEsc } from "./layout-logica.ts";

export function usePopover<T extends HTMLElement = HTMLElement>(caixa: RefObject<HTMLElement | null>, aberto: boolean, fechar: () => void): RefObject<T | null> {
  const flutuante = useRef<T>(null);
  const fecharAgora = useRef(fechar);
  fecharAgora.current = fechar;

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => {
      const c = caixa.current;
      if (c && !c.contains(e.target as Node)) fecharAgora.current();
    };
    const tecla = (e: KeyboardEvent) => {
      if (!consumirEsc(e)) return;
      fecharAgora.current();
      // O foco volta para o botão que abriu, para quem navega pelo teclado.
      caixa.current?.querySelector<HTMLElement>("button, [tabindex]")?.focus();
    };
    document.addEventListener("pointerdown", fora, true);
    // Em captura: o Esc é tratado aqui antes de chegar às teclas da página (interromper a missão, o mapa).
    document.addEventListener("keydown", tecla, true);
    return () => { document.removeEventListener("pointerdown", fora, true); document.removeEventListener("keydown", tecla, true); };
  }, [aberto, caixa]);

  useLayoutEffect(() => {
    if (!aberto) return;
    const prender = () => {
      const el = flutuante.current;
      if (!el) return;
      el.style.translate = ""; el.style.maxWidth = ""; el.style.maxHeight = ""; el.style.minWidth = "";
      const r = el.getBoundingClientRect();
      const tela = { width: document.documentElement.clientWidth || innerWidth, height: innerHeight };
      const p = clampPopover({ left: r.left, top: r.top, width: r.width, height: r.height }, tela);
      if (r.width > p.maxWidth) el.style.minWidth = "0";
      el.style.maxWidth = `${p.maxWidth}px`;
      el.style.maxHeight = `${p.maxHeight}px`;
      const dx = Math.round(p.left - r.left), dy = Math.round(p.top - r.top);
      if (dx || dy) el.style.translate = `${dx}px ${dy}px`;
    };
    prender();
    addEventListener("resize", prender);
    visualViewport?.addEventListener("resize", prender);
    // O conteúdo mudou (a lista chegou ou cresceu): prende de novo. Observa o conteúdo, não o tamanho,
    // para o próprio ajuste de altura não disparar outra volta.
    const mudou = new MutationObserver(() => prender());
    if (flutuante.current) mudou.observe(flutuante.current, { childList: true, subtree: true, characterData: true });
    return () => { mudou.disconnect(); removeEventListener("resize", prender); visualViewport?.removeEventListener("resize", prender); };
  }, [aberto]);

  return flutuante;
}
