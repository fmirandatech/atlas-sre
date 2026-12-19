/**
 * Número que conta: quando o valor muda, ele passa pelos números do meio numa mola curta
 * (valorContado, em movimento-logica.ts) e dá um leve aceno. Só nos temas de movimento "rico"
 * (transição suave) e com movimento ligado; senão, troca seco, como antes. Leitores de tela
 * recebem só o valor final.
 */
import { useEffect, useRef, useState } from "react";
import { valorContado } from "./movimento-logica.ts";
import { useMovimento } from "./movimento.ts";

export function NumeroQueConta({ valor }: { valor: number }) {
  const { rico } = useMovimento();
  const [mostrado, setMostrado] = useState(valor);
  const [vez, setVez] = useState(0);
  const naTela = useRef(valor);

  useEffect(() => {
    // Parte do que está na tela: um valor novo no meio da contagem continua dali, sem pulo.
    const de = naTela.current;
    if (!rico || de === valor) { naTela.current = valor; setMostrado(valor); return; }
    setVez((n) => n + 1);
    const t0 = performance.now();
    let q = 0;
    const passo = (agora: number) => {
      const v = valorContado(de, valor, agora - t0);
      naTela.current = v;
      setMostrado(v);
      if (v !== valor) q = requestAnimationFrame(passo);
    };
    q = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(q);
  }, [valor, rico]);

  // A classe alterna a cada mudança, para o aceno do CSS recomeçar.
  return (
    <span className={`numero-conta ${vez ? (vez % 2 ? "mudou-a" : "mudou-b") : ""}`}>
      <span aria-hidden="true">{mostrado}</span>
      <span className="sr-only">{valor}</span>
    </span>
  );
}
