/**
 * Comandos (e subagentes) que o agente deixou rodando em segundo plano. Quando o agente encerra o turno com algo
 * ainda vivo, a missão não acabou: o harness o acorda quando o comando termina. Fechar a sessão ali mata o comando
 * no meio e dá por concluído o que não foi. Por isso a missão espera, com dois limites:
 *  - prazo: um processo que nunca termina (um servidor) não segura a missão para sempre;
 *  - folga: terminou tudo, mas o agente não voltou a falar.
 */
export interface Tarefa { task_id: string; description?: string }

export class SegundoPlano {
  #vivas: Tarefa[] = [];
  /** Algo terminou depois que o agente começou a última mensagem: ele ainda não sabe, e o harness vai avisá-lo. */
  #avisoACaminho = false;
  #esperando = false;
  #prazo?: NodeJS.Timeout;
  #folga?: NodeJS.Timeout;
  readonly o: { prazoMs: number; folgaMs: number; encerrar: (motivo: "prazo" | "vazio", rodando: string[]) => void };
  constructor(o: { prazoMs: number; folgaMs: number; encerrar: (motivo: "prazo" | "vazio", rodando: string[]) => void }) { this.o = o; }

  /** A lista inteira do que está vivo, a cada mudança (é assim que o SDK manda). */
  mudou(tarefas: Tarefa[]): void {
    if (tarefas.length < this.#vivas.length) this.#avisoACaminho = true;
    this.#vivas = tarefas;
    if (this.#esperando && !tarefas.length) this.#contarFolga();
  }

  temQueEsperar(): boolean { return this.#vivas.length > 0 || this.#avisoACaminho; }

  /** O agente encerrou o turno, e temQueEsperar() deu verdadeiro. */
  esperar(): void {
    this.parar();
    this.#esperando = true;
    this.#prazo = setTimeout(() => this.#encerrar("prazo"), this.o.prazoMs);
    if (!this.#vivas.length) this.#contarFolga();
  }

  /** O agente começou uma mensagem nova: já recebeu o que havia para receber. */
  agenteVoltou(): void { this.#avisoACaminho = false; this.parar(); }

  parar(): void { this.#esperando = false; clearTimeout(this.#prazo); clearTimeout(this.#folga); }

  #contarFolga(): void { clearTimeout(this.#folga); this.#folga = setTimeout(() => this.#encerrar("vazio"), this.o.folgaMs); }
  #encerrar(motivo: "prazo" | "vazio"): void { const rodando = this.#vivas.map((t) => t.description ?? t.task_id); this.parar(); this.o.encerrar(motivo, rodando); }
}

/**
 * Um resultado sem chamada ao modelo e sem texto. Ao retomar uma sessão que tinha um comando em segundo plano
 * quando parou, o harness primeiro dá baixa nele assim, e só depois responde à mensagem. Pura.
 */
export const turnoVazio = (m: { subtype?: string; num_turns?: number; result?: unknown }): boolean =>
  m.subtype === "success" && !m.num_turns && !String(m.result ?? "").trim();
