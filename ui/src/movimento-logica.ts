/**
 * Decisão do movimento, sem navegador: o que anima, a partir do tema aplicado, da preferência do
 * sistema ("reduzir movimento") e da escolha da pessoa (o interruptor "movimento", guardado no
 * navegador). Também as contas pequenas do movimento: a curva de mola, o número que conta e o
 * amortecimento usado pelo fundo e pelo mapa. A parte do navegador fica em movimento.ts.
 *
 * Regras:
 * - "reduzir movimento" do sistema vence tudo: nada anima e o fundo em 3D nem é baixado;
 * - a pessoa pode desligar o movimento; ligar não passa por cima do sistema;
 * - o fundo vem do tema (nenhum, estrelas, nebulosa). Sem movimento, ou sem WebGL, ele fica parado;
 * - os extras (números que contam, microinterações, transição com continuidade) são dos temas de
 *   transição "suave": o Console de bordo (varredura) continua com o que já tinha.
 */

export type FundoDoTema = "nenhum" | "estrelas" | "nebulosa";

/** O que a decisão lê do tema (um pedaço de Tema, para testar sem montar um tema inteiro). */
export interface MovimentoDoTema {
  formas: { transicao: "nenhuma" | "suave" | "varredura" };
  movimento: { fundo: FundoDoTema; intensidade: number; entradaPaineis: boolean };
}

export interface EntradaDoMovimento {
  tema: MovimentoDoTema | null;
  /** prefers-reduced-motion: reduce. */
  sistemaReduz: boolean;
  /** Escolha da pessoa: false desliga; true ou null (não escolheu) deixam ligado. */
  escolha: boolean | null;
  /** Celular ou tela de toque: versão leve do fundo. */
  celular: boolean;
  /** false quando o WebGL faltou ou falhou: o fundo fica parado. */
  webgl: boolean;
}

export interface DecisaoDoMovimento {
  /** Alguma coisa anima. */
  animar: boolean;
  /** Os extras do tema suave: números que contam, microinterações, transição com continuidade. */
  rico: boolean;
  /** O desenho do fundo pedido pelo tema (aparece parado quando não anima). */
  fundo: FundoDoTema;
  /** O fundo vivo em three.js: só quando anima, o tema pede fundo e há WebGL. */
  fundo3d: boolean;
  /** Versão leve (menos partículas, densidade de pixels menor). */
  leve: boolean;
  /** Painéis entram em sequência. */
  entradaPaineis: boolean;
  /** 0 a 1, do tema. */
  intensidade: number;
}

export function decidirMovimento(e: EntradaDoMovimento): DecisaoDoMovimento {
  const fundo = e.tema?.movimento.fundo ?? "nenhum";
  const intensidade = Math.min(1, Math.max(0, e.tema?.movimento.intensidade ?? 0));
  const animar = !e.sistemaReduz && e.escolha !== false;
  return {
    animar,
    rico: animar && e.tema?.formas.transicao === "suave",
    fundo,
    fundo3d: animar && fundo !== "nenhum" && intensidade > 0 && e.webgl,
    leve: e.celular,
    entradaPaineis: animar && !!e.tema?.movimento.entradaPaineis,
    intensidade,
  };
}

export interface ParametrosDoFundo {
  /** Quantas estrelas no campo. */
  estrelas: number;
  /** Densidade de pixels do desenho (limitada: no celular, 1). */
  pixelRatio: number;
  /** Nuvens suaves de cor atrás das estrelas. */
  nebulosa: boolean;
  /** Quadros por segundo quando nada está acontecendo (deriva lenta); no salto, o máximo da tela. */
  quadrosParado: number;
  /** Quanto o salto da troca de área avança (unidades da cena). */
  salto: number;
}

/** Tamanho do fundo vivo para a decisão e a tela. */
export function parametrosDoFundo(d: Pick<DecisaoDoMovimento, "fundo" | "leve" | "intensidade">, dpr: number): ParametrosDoFundo {
  const escala = 0.5 + d.intensidade;
  return {
    estrelas: Math.round((d.leve ? 450 : 1400) * escala),
    pixelRatio: Math.min(dpr || 1, d.leve ? 1 : 1.5),
    nebulosa: d.fundo === "nebulosa",
    quadrosParado: d.leve ? 24 : 30,
    salto: 6 + 8 * d.intensidade,
  };
}

/**
 * Mola criticamente amortecida, de 0 a 1: sai rápido e assenta sem passar do ponto.
 * `x` é o tempo normalizado (0 a 1); `rigidez` controla quanto ela já chegou no fim.
 */
export function mola(x: number, rigidez = 7): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const w = rigidez * x;
  // Normaliza para terminar exatamente em 1.
  const fim = 1 - (1 + rigidez) * Math.exp(-rigidez);
  return (1 - (1 + w) * Math.exp(-w)) / fim;
}

/** O valor que o número que conta mostra `ms` depois de começar a ir de `de` para `para`. */
export function valorContado(de: number, para: number, ms: number, duracao = 650): number {
  if (de === para || ms >= duracao) return para;
  return Math.round(de + (para - de) * mola(ms / duracao));
}

/** Um passo de amortecimento exponencial (independe da taxa de quadros): anda do atual para o alvo. */
export function amortecer(atual: number, alvo: number, dt: number, rapidez: number): number {
  if (!(dt > 0)) return atual;
  return alvo + (atual - alvo) * Math.exp(-rapidez * dt);
}

/** A curva de mola em CSS (linear()), gerada da mesma conta, para transições e animações. */
export function molaCss(pontos = 16, rigidez = 7): string {
  const v: string[] = [];
  for (let i = 0; i <= pontos; i++) v.push(String(Math.round(mola(i / pontos, rigidez) * 1000) / 1000));
  return `linear(${v.join(", ")})`;
}
