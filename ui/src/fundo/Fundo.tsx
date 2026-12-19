/**
 * Fundo da Ponte, atrás de todo o conteúdo: o desenho que o tema pede (estrelas ou nebulosa).
 * Este arquivo fica no pacote principal e não traz three.js: o fundo vivo (FundoEstelar.tsx) só é
 * baixado quando a decisão de movimento manda (sem "reduzir movimento", com o interruptor ligado e
 * com WebGL). Fora disso, e enquanto o vivo carrega, aparece o fundo parado, só em CSS.
 */
import { lazy, Suspense } from "react";
import { useMovimento, avisarFalhaWebgl } from "../movimento.ts";
import { useTema } from "../tema.ts";

const FundoEstelar = lazy(() => import("./FundoEstelar.tsx"));

export function Fundo() {
  const d = useMovimento();
  const tema = useTema();
  if (d.fundo === "nenhum") return null;
  return (
    <div className={`fundo-vivo fundo-${d.fundo}`} aria-hidden="true">
      <div className="fundo-parado" />
      {d.fundo3d && (
        <Suspense fallback={null}>
          {/* Trocar de tema, de versão leve ou de desenho refaz a cena com as cores e o tamanho novos. */}
          <FundoEstelar key={`${tema?.id}-${d.fundo}-${d.leve}-${d.intensidade}`} decisao={d} aoFalhar={avisarFalhaWebgl} />
        </Suspense>
      )}
    </div>
  );
}
