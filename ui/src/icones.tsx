/**
 * Pack de ícones das estações, desenhado para o Atlas: linguagem de console de ponte de comando
 * (formas cheias, cápsulas arredondadas, partes acesas), numa grade de 24 px e uma cor só
 * (currentColor, que segue a cor da estação). SVG puro: nítido em qualquer tamanho e leve.
 * Inspirado em nave espacial, sem símbolos, silhuetas ou nomes registrados de terceiros.
 * Este é o conjunto "console". O tema escolhe o conjunto (chave icones do tema.yaml): "console"
 * (este) ou "linha" (logo abaixo, o do tema padrão). Um conjunto desconhecido cai no "console".
 */
import type { ReactNode } from "react";
import { useTema } from "./tema.ts";

const F = { fill: "currentColor", stroke: "none" } as const;

const DESENHOS: Record<string, ReactNode> = {
  // Ponte: a tela principal da ponte de comando, com o console embaixo.
  ponte: <>
    <path d="M3.5 8.5c0-2 1.5-3.5 3.5-3.5h10c2 0 3.5 1.5 3.5 3.5V12c0 1.4-1.1 2.5-2.5 2.5h-12C4.6 14.5 3.5 13.4 3.5 12Z" />
    <path d="M7 10.5c1.5-1.8 3.2-2.7 5-2.7s3.5.9 5 2.7" opacity="0.6" />
    <rect x="5" y="17" width="6" height="3" rx="1.5" {...F} />
    <rect x="13" y="17" width="6" height="3" rx="1.5" {...F} opacity="0.55" />
  </>,
  // Frota: naves em formação (setas genéricas), a líder à frente.
  frota: <>
    <path d="M12 3.5 15.5 11 12 9.4 8.5 11Z" {...F} />
    <path d="M6 11.5 8.6 17 6 15.8 3.4 17Z" {...F} opacity="0.7" />
    <path d="M18 11.5 20.6 17 18 15.8 15.4 17Z" {...F} opacity="0.7" />
    <path d="M12 13v7.5" strokeDasharray="0.1 2.6" opacity="0.6" />
  </>,
  // Missões: a sonda lançada, com a trajetória pontilhada.
  missoes: <>
    <path d="M4 20c3-1 5.5-3.2 7.6-6.4" strokeDasharray="0.1 2.6" />
    <path d="M13 12.5 11.5 11l5.8-5.8c.8-.8 2.2-1 3.1-.7.3.9.1 2.3-.7 3.1Z" {...F} />
    <path d="m11.5 11-2.6.4-1.4 1.4 2.8.6M13 12.5l-.4 2.6-1.4 1.4-.6-2.8" />
  </>,
  // Tripulação: o oficial e a equipe atrás, em cápsulas.
  tripulacao: <>
    <circle cx="12" cy="7.5" r="3.2" {...F} />
    <path d="M6.5 20v-1.5c0-2.8 2.4-4.8 5.5-4.8s5.5 2 5.5 4.8V20Z" {...F} />
    <circle cx="4.8" cy="9.5" r="2" opacity="0.7" />
    <circle cx="19.2" cy="9.5" r="2" opacity="0.7" />
    <path d="M2.5 18c0-1.8 1-3 2.6-3.4M21.5 18c0-1.8-1-3-2.6-3.4" opacity="0.7" />
  </>,
  // Alertas: o farol de alerta, com as barras de aviso piscando dos lados.
  alertas: <>
    <path d="M8 17.5v-5a4 4 0 0 1 8 0v5Z" {...F} />
    <rect x="6" y="17.5" width="12" height="3" rx="1.5" />
    <path d="M3 8.5 5 9.6M21 8.5l-2 1.1M12 3.5V5.6M6.3 4.8l1.4 1.7M17.7 4.8l-1.4 1.7" />
  </>,
  // Esteira: o conduto de energia, com os pulsos passando.
  esteira: <>
    <rect x="2.5" y="8" width="19" height="8" rx="4" />
    <rect x="6" y="10.5" width="3" height="3" rx="1.5" {...F} />
    <rect x="10.5" y="10.5" width="3" height="3" rx="1.5" {...F} opacity="0.7" />
    <rect x="15" y="10.5" width="3" height="3" rx="1.5" {...F} opacity="0.4" />
  </>,
  // Comunicações: o painel de comunicação abrindo o canal.
  comunicacoes: <>
    <rect x="9" y="9" width="6" height="11.5" rx="3" {...F} />
    <path d="M6.2 6.2a8 8 0 0 1 11.6 0" />
    <path d="M3.4 3.4a12 12 0 0 1 17.2 0" opacity="0.6" />
    <circle cx="12" cy="13" r="1.2" stroke="none" style={{ fill: "var(--sobre-cor)" }} />
  </>,
  // Executor: o núcleo de energia, o que age.
  executor: <>
    <rect x="7" y="3" width="10" height="18" rx="5" />
    <path d="M13 6.5 9.6 12.5h3l-1 5 3.4-6h-3Z" {...F} />
  </>,
  // Encaminhar: a rota de navegação que vira para outro destino.
  encaminhamentos: <>
    <circle cx="5" cy="18" r="2.2" {...F} />
    <path d="M7 16.5c2.5-1.8 3-4.5 3-7S11.5 5 15 5h2.5" />
    <path d="m15.5 2 3.2 3-3.2 3" />
    <circle cx="19" cy="17" r="2" opacity="0.6" />
  </>,
  // Diário de bordo: o tablet de registro, com as linhas e o botão.
  diario: <>
    <rect x="5.5" y="2.5" width="13" height="19" rx="3" />
    <rect x="8" y="5.5" width="8" height="2.6" rx="1.3" {...F} />
    <path d="M8.5 11.5h7M8.5 14.5h5" opacity="0.7" />
    <circle cx="12" cy="18.3" r="1.1" {...F} />
  </>,
  // Registros: a pilha de dados, em cápsulas.
  registros: <>
    <rect x="3" y="4" width="18" height="4" rx="2" {...F} />
    <rect x="3" y="10" width="18" height="4" rx="2" />
    <rect x="3" y="16" width="12" height="4" rx="2" opacity="0.7" />
  </>,
  // Trilha: a rota plotada na carta de navegação, de marco a marco.
  trilha: <>
    <path d="M5.5 18.5c3-.5 4-3.5 6.5-5.5s4.5-4.5 6.5-5.5" strokeDasharray="0.1 2.6" />
    <circle cx="5.5" cy="18.5" r="2.3" {...F} />
    <path d="M18.5 3.5 21 8h-5Z" {...F} />
  </>,
  // Configuração: o painel de engenharia, com as alavancas.
  configuracao: <>
    <path d="M6 3.5v17M12 3.5v17M18 3.5v17" opacity="0.5" />
    <rect x="3.5" y="12" width="5" height="3.4" rx="1.7" {...F} />
    <rect x="9.5" y="6" width="5" height="3.4" rx="1.7" {...F} />
    <rect x="15.5" y="14.5" width="5" height="3.4" rx="1.7" {...F} />
  </>,
  // Mais: o painel de estações, em blocos arredondados de console.
  mais: <>
    <path d="M4 7.5a3.5 3.5 0 0 1 3.5-3.5H11v7H4Z" {...F} />
    <rect x="13" y="4" width="7" height="7" rx="3.5" />
    <rect x="4" y="13" width="7" height="7" rx="3.5" />
    <path d="M13 13h3.5a3.5 3.5 0 0 1 3.5 3.5V20h-7Z" {...F} opacity="0.6" />
  </>,
};

/**
 * Conjunto "linha", do tema padrão: traço fino e contínuo, sem preenchimento, na mesma grade de
 * 24 px. Desenho próprio, de linguagem de software de operação; o espaço aparece só de leve (a
 * órbita da Central, a trajetória das Missões, a rota da Trilha). Mesmos ids do "console".
 */
const LINHA: Record<string, ReactNode> = {
  // Central: o ponto de base com uma órbita inclinada e um satélite no traço.
  ponte: <>
    <circle cx="12" cy="12" r="3.2" />
    <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-20 12 12)" />
    <circle cx="19.6" cy="8.2" r="1" fill="currentColor" stroke="none" />
  </>,
  // Infraestrutura: três servidores empilhados, cada um com a luz de estado.
  frota: <>
    <rect x="3.5" y="4" width="17" height="4.6" rx="1.6" />
    <rect x="3.5" y="9.7" width="17" height="4.6" rx="1.6" />
    <rect x="3.5" y="15.4" width="17" height="4.6" rx="1.6" />
    <path d="M7 6.3h.01M7 12h.01M7 17.7h.01" strokeWidth="2.2" />
    <path d="M11 6.3h6M11 12h6M11 17.7h4" opacity="0.55" />
  </>,
  // Missões: a trajetória que sai do chão, pontilhada no começo, e chega ao alvo.
  missoes: <>
    <path d="M3.5 20.5c1.2-.4 2.4-1 3.5-1.8" strokeDasharray="0.01 2.4" />
    <path d="M9.4 16.6C12.6 13.8 15 10 16.4 5.6" />
    <path d="m13.6 6.9 2.9-2.4 1.6 3.4" />
    <circle cx="19.5" cy="17.5" r="2" opacity="0.6" />
  </>,
  // Equipe: duas pessoas, a da frente e a de trás.
  tripulacao: <>
    <circle cx="9.5" cy="8.5" r="3.3" />
    <path d="M3.5 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5" />
    <path d="M15.6 5.6a3 3 0 0 1 0 5.8M17.6 14.8c1.6.6 2.6 2.2 2.9 4.2" opacity="0.6" />
  </>,
  // Alertas: o triângulo de aviso, de cantos suaves.
  alertas: <>
    <path d="M10.3 4.6a2 2 0 0 1 3.4 0l7 12.2a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3Z" />
    <path d="M12 9.5v4" />
    <path d="M12 16.6h.01" strokeWidth="2.2" />
  </>,
  // Esteira: as etapas ligadas em sequência, a última à frente.
  esteira: <>
    <circle cx="5" cy="12" r="2" />
    <circle cx="12" cy="12" r="2" />
    <circle cx="19" cy="12" r="2" opacity="0.6" />
    <path d="M7 12h3M14 12h3" />
    <path d="M5 7.5V6a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 19 6v1.5" opacity="0.45" />
  </>,
  // Comunicações: o balão de conversa com o sinal saindo.
  comunicacoes: <>
    <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h7A2.5 2.5 0 0 1 16 6.5v5a2.5 2.5 0 0 1-2.5 2.5H9l-3.5 3v-3A2.5 2.5 0 0 1 4 11.5Z" />
    <path d="M18.5 8.5a4.5 4.5 0 0 1 0 6M20.8 6.3a7.6 7.6 0 0 1 0 10.4" opacity="0.6" />
  </>,
  // Executor: o terminal, com o sinal de pronto e o cursor.
  executor: <>
    <rect x="3" y="4.5" width="18" height="15" rx="2.5" />
    <path d="m7 10 2.5 2L7 14" />
    <path d="M12 14.5h4.5" />
  </>,
  // Encaminhar: o caminho que se divide e segue para outro destino.
  encaminhamentos: <>
    <path d="M4 18.5h3.5c3.5 0 5-2 5-5.5V6" />
    <path d="m9.5 8.5 3-3 3 3" />
    <path d="M12.5 13c0 3.5 1.5 5.5 5 5.5H20" opacity="0.6" />
    <path d="m18 16.3 2.2 2.2-2.2 2.2" opacity="0.6" />
  </>,
  // Registro: a folha com o canto dobrado e as linhas escritas.
  diario: <>
    <path d="M6.5 3.5h7.5l4.5 4.5v10.5a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z" />
    <path d="M13.5 3.5v3.2a1.3 1.3 0 0 0 1.3 1.3H18.5" />
    <path d="M8 12.5h8M8 16h5.5" opacity="0.6" />
  </>,
  // Registros: a base de dados em camadas.
  registros: <>
    <ellipse cx="12" cy="6" rx="7.5" ry="2.8" />
    <path d="M4.5 6v12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8V6" />
    <path d="M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" opacity="0.6" />
  </>,
  // Trilha: a rota marcada entre a origem e o ponto de chegada.
  trilha: <>
    <circle cx="5.5" cy="18.5" r="2" />
    <path d="M7.5 18.5h6a3 3 0 0 0 0-6h-3a3 3 0 0 1 0-6h3" strokeDasharray="0.01 2.6" />
    <path d="M18 9.6c-1.8-1.6-2.8-3-2.8-4.3a2.8 2.8 0 0 1 5.6 0c0 1.3-1 2.7-2.8 4.3Z" />
    <path d="M18 5.3h.01" strokeWidth="2" />
  </>,
  // Configuração: os controles deslizantes, cada um num ponto.
  configuracao: <>
    <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="17" r="2" />
  </>,
  // Som ligado: o alto-falante com duas ondas saindo.
  som: <>
    <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4Z" />
    <path d="M15.6 9.2a4 4 0 0 1 0 5.6M18.3 6.6a7.6 7.6 0 0 1 0 10.8" />
  </>,
  // Mudo: o mesmo alto-falante, com o xis no lugar das ondas.
  mudo: <>
    <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4Z" />
    <path d="m15.5 9.5 5 5M20.5 9.5l-5 5" />
  </>,
  // Mais: as áreas em quatro blocos, um deles destacado.
  mais: <>
    <rect x="4" y="4" width="6.5" height="6.5" rx="2" />
    <rect x="13.5" y="4" width="6.5" height="6.5" rx="2" />
    <rect x="4" y="13.5" width="6.5" height="6.5" rx="2" />
    <circle cx="16.75" cy="16.75" r="3.25" opacity="0.6" />
  </>,
};

/** Os ids que o pack desenha (para conferir que toda estação tem o seu). */
export const ICONES = Object.keys(DESENHOS);

/** Conjuntos de ícones por nome (o do tema.yaml), com a espessura do traço de cada um. */
const CONJUNTOS: Record<string, Record<string, ReactNode>> = { console: DESENHOS, linha: LINHA };
const TRACO: Record<string, number> = { console: 2, linha: 1.6 };

/** O ícone de uma estação, no conjunto do tema; um id sem desenho cai no da Ponte. */
export function Icone({ id, tamanho = 22, classe = "" }: { id: string; tamanho?: number; classe?: string }) {
  const nome = useTema()?.icones ?? "console";
  const conjunto = CONJUNTOS[nome] ?? DESENHOS;
  return (
    <svg className={`icone ${classe}`} width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={TRACO[nome] ?? 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {conjunto[id] ?? conjunto.ponte ?? DESENHOS[id] ?? DESENHOS.ponte}
    </svg>
  );
}
