/**
 * O @ numa caixa de texto: sugestões de caminho (a pasta do pacote; no pacote Atlas, as pastas do HOME),
 * vindas de GET /caminhos do core. Usado na conversa e no despacho de missões.
 */
import { useEffect, useRef, useState, type KeyboardEvent as TeclaReact, type ReactNode, type RefObject } from "react";
import { core } from "./api.ts";
import { tokenArroba, aplicarCaminho, type TokenArroba } from "./arroba.ts";

type Sug = { caminho: string; pasta: boolean };

export function useArroba(caixa: RefObject<HTMLTextAreaElement | null>, texto: string, setTexto: (t: string) => void): {
  olhar: (valor: string, cursor: number) => void;
  tecla: (e: TeclaReact) => boolean;
  saiu: () => void;
  lista: ReactNode;
} {
  const [arroba, setArroba] = useState<{ t: TokenArroba; itens: Sug[]; sel: number } | null>(null);
  const busca = useRef(0);
  const olhar = (valor: string, cursor: number) => {
    const t = tokenArroba(valor, cursor);
    const n = ++busca.current;
    if (!t) { setArroba(null); return; }
    core(`/caminhos?q=${encodeURIComponent(t.q)}`)
      .then((r: any) => { if (n === busca.current) setArroba(r?.itens?.length ? { t, itens: r.itens, sel: 0 } : null); })
      .catch(() => { if (n === busca.current) setArroba(null); });
  };
  const escolher = (sug: Sug) => {
    if (!arroba) return;
    const r = aplicarCaminho(texto, arroba.t, sug);
    setTexto(r.texto);
    requestAnimationFrame(() => { caixa.current?.focus(); caixa.current?.setSelectionRange(r.cursor, r.cursor); });
    if (sug.pasta) olhar(r.texto, r.cursor); else { busca.current++; setArroba(null); }
  };
  const tecla = (e: TeclaReact): boolean => {
    if (!arroba) return false;
    const n = arroba.itens.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setArroba({ ...arroba, sel: (arroba.sel + (e.key === "ArrowDown" ? 1 : n - 1)) % n }); return true; }
    if ((e.key === "Tab" && !e.shiftKey) || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); escolher(arroba.itens[arroba.sel]); return true; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); busca.current++; setArroba(null); return true; }
    return false;
  };
  // Sair da caixa fecha a lista, mas só depois do toque ou clique numa sugestão ter chegado
  // (no celular, o blur pode vir antes do click); se o foco voltou à caixa, a lista fica.
  const relogio = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(relogio.current), []);
  const saiu = () => {
    const n = busca.current;
    clearTimeout(relogio.current);
    relogio.current = setTimeout(() => { if (n === busca.current && document.activeElement !== caixa.current) { busca.current++; setArroba(null); } }, 200);
  };
  const lista = arroba ? (
    <ul className="cv-arroba" role="listbox" aria-label="caminhos">
      {arroba.itens.map((sug, i) => (
        // Escolhe no click (toque ou mouse); o mousedown só segura o foco na caixa, para o teclado do celular não fechar.
        <li key={sug.caminho} role="option" aria-selected={i === arroba.sel} className={i === arroba.sel ? "sel" : ""}
          onMouseDown={(e) => e.preventDefault()} onClick={() => escolher(sug)}>
          <span aria-hidden>{sug.pasta ? "▸" : "·"}</span> <span className="cv-arroba-caminho">{sug.caminho}</span>
        </li>
      ))}
      <li className="dica dica-teclado">↑ ↓ escolhe · Tab ou Enter aceita · Esc fecha</li>
    </ul>
  ) : null;
  return { olhar, tecla, saiu, lista };
}
