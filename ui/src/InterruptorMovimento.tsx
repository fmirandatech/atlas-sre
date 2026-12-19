/**
 * Interruptor "movimento" da pessoa, guardado neste navegador (movimento.ts). Desligado, nada
 * anima: o fundo fica parado e as telas trocam sem transição. Quando o sistema pede menos
 * movimento, o sistema vence e o interruptor aparece travado, com o motivo.
 * Encaixado na Aparência (Configuração › Atlas), pela prop `extra` do SeletorTema.
 * Os textos vêm do vocabulário do tema (configuracao.movimento.*).
 */
import { definirMovimento, useEscolhaMovimento } from "./movimento.ts";
import { t } from "./vocabulario.ts";
import { useTema } from "./tema.ts";

export function InterruptorMovimento() {
  const { escolha, sistemaReduz } = useEscolhaMovimento();
  // Redesenha na troca de tema (o texto muda de vocabulário).
  useTema();
  const ligado = !sistemaReduz && escolha !== false;
  return (
    <div className="interruptor-movimento">
      <button type="button" role="switch" aria-checked={ligado} disabled={sistemaReduz}
        className={`pilula ${ligado ? "" : "contorno"}`} onClick={() => definirMovimento(!ligado)}>
        {t(ligado ? "configuracao.movimento.ligado" : "configuracao.movimento.desligado")}
      </button>
      <span className="fraco pequeno">{t(sistemaReduz ? "configuracao.movimento.sistema" : "configuracao.movimento.explica")}</span>
    </div>
  );
}
