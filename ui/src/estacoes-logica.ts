/**
 * Decisões das outras estações (frente C), em funções puras para o teste.
 */

/**
 * Diário no celular e no tablet: cabe um painel por vez. A lista fica à frente até o operador
 * escolher um registro; a nota mais recente, que abre sozinha, não tira a lista da tela.
 */
export function vistaDoDiario(escolheu: boolean, atual: string | null): "lista" | "leitor" {
  return escolheu && atual ? "leitor" : "lista";
}

/** Pilha do leitor do Diário: a nota nova vai para o topo, sem repetir o topo, e guarda no máximo 30. */
export function empilharNota(pilha: string[], caminho: string, limite = 30): string[] {
  return pilha.at(-1) === caminho ? pilha : [...pilha, caminho].slice(-limite);
}
