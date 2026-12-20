/**
 * Interface de motor de agente. O núcleo do Atlas não sabe qual modelo nem qual
 * SDK roda a missão: só conversa com um MotorDeAgente.
 *
 * Primeira rodada: `claude` (Claude Agent SDK: assinatura, API Anthropic, Bedrock
 * ou Vertex) e `proprio` (laço do Atlas sobre o AI SDK: qualquer provedor com
 * chamada de ferramenta). Depois, pela mesma interface: Codex SDK etc.
 *
 * Segurança NÃO mora aqui: o motor só recebe as ferramentas do atlas-mcp (onde
 * fica o portão) e as de leitura do papel. Shell e escrita nativas ficam desligadas.
 */
import type { TipoEvento } from "./eventos.ts";
import type { AnexoPronto } from "./anexos.ts";

export interface Capacidades {
  transmitir: boolean;        // eventos enquanto roda
  intervir: boolean;          // mandar instrução no meio
  interromper: boolean;
  retomarNoTerminal: boolean; // ex.: claude --resume
  subagentes: boolean;        // times
  custo: boolean;             // devolve custo em US$
}

export interface Subagente { descricao: string; sistema: string; ferramentas: string[]; perfil: string }

export interface PedidoPermissao { nome: string; entrada: Record<string, any>; titulo: string | null; motivo: string | null; caminhoBloqueado: string | null; sugestoes: any[]; sinal?: AbortSignal }
export interface RespostaPermissao { decisao: "uma-vez" | "sempre" | "negar"; motivo?: string; expirou?: boolean }

export interface OpcoesMissao {
  /** Modo de permissão do harness (plano 6A). */
  modo?: "default" | "acceptEdits" | "plan" | "auto" | "bypassPermissions";
  /** Pergunta ao operador pela Ponte o que o harness perguntaria. */
  pedirPermissao?: (p: PedidoPermissao) => Promise<RespostaPermissao>;
  /** O teto do agente deixa aceitar edições sem perguntar? Se não, o cartão nem oferece. */
  podeAceitarEdicoes?: boolean;
  /** A sessão do motor, assim que ele a abre. */
  aoAbrirSessao?: (sessao: string) => void;
  missaoId: number;
  /** Pasta em que a missão roda (a cópia de trabalho); sem ela, a do pacote. O ambiente é sempre o do pacote. */
  pasta?: string;
  sistema: string;                         // prompt de sistema do papel ou do líder
  pedido: string;                          // primeira mensagem (pedido + contexto)
  modelo: string;                          // já resolvido a partir do perfil
  ferramentasMcp: string[];                // ferramentas MCP liberadas além das do atlas-mcp (ex.: mcp__grafana__query_prometheus)
  subagentes?: Record<string, Subagente>;  // time
  tetoUsd: number;
  maxTurnos: number;
  retomarSessao?: string | null;           // continuar uma missão anterior
  anexos?: AnexoPronto[];                  // prints, planilhas, PDF e texto que vão com o pedido
  esforco?: string | null;                 // raciocínio (effort do SDK): low | medium | high | max
  emitir: (tipo: TipoEvento, dados: Record<string, unknown>, agente?: string | null) => void;
  /** Sinal efêmero de atividade (pensando, escrevendo, preparando ferramenta): só para a Ponte, ao vivo. */
  sinal?: (fase: "pensando" | "escrevendo" | "ferramenta", ferramenta?: string | null, agente?: string | null) => void;
  /** A fala do agente enquanto ele escreve (texto acumulado do bloco). Opcional: só motor com streaming. */
  fala?: (bloco: number, texto: string, agente?: string | null) => void;
}

export interface ResultadoMotor {
  ok: boolean; texto: string; erro?: string; sessao: string | null; custoUsd: number | null; turnos: number | null;
}

export interface Execucao {
  enviar(texto: string, anexos?: AnexoPronto[]): void;   // intervenção (com anexos, se houver)
  interromper(): Promise<void>;
  /** Troca o modo de permissão do harness com a missão rodando (plano 8). */
  mudarModo?(modo: "default" | "acceptEdits" | "plan" | "auto" | "bypassPermissions"): Promise<void>;
  terminado: Promise<ResultadoMotor>;
}

export interface MotorDeAgente {
  id: string;
  nome: string;
  capacidades: Capacidades;
  iniciar(o: OpcoesMissao): Execucao;
  /** O comando para retomar a sessão no terminal, na pasta dada (a cópia de trabalho) ou na do pacote. */
  comandoTerminal?(sessao: string, pasta?: string): string;
  /** Pronto para uso nesta instalação (modelo e provedor configurados). Sem isto, conta como pronto. */
  configurado?(): boolean;
  /** Como retomar a sessão no herdr: tipo de agente que o herdr conhece e argumentos. */
  herdr?: { kind: string; cwd: string; args(sessao: string): string[] };
}

/** Fila assíncrona: entrada em streaming para o motor (intervenções do operador). */
export class Fila<T> implements AsyncIterable<T> {
  private itens: T[] = [];
  private esperando: ((r: IteratorResult<T>) => void) | null = null;
  private fechada = false;
  empurrar(v: T) {
    if (this.fechada) return;
    if (this.esperando) { const e = this.esperando; this.esperando = null; e({ value: v, done: false }); }
    else this.itens.push(v);
  }
  fechar() {
    this.fechada = true;
    if (this.esperando) { const e = this.esperando; this.esperando = null; e({ value: undefined as any, done: true }); }
  }
  get vazia() { return this.itens.length === 0; }
  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        if (this.itens.length) return Promise.resolve({ value: this.itens.shift()!, done: false });
        if (this.fechada) return Promise.resolve({ value: undefined as any, done: true });
        return new Promise((r) => (this.esperando = r));
      },
    };
  }
}
