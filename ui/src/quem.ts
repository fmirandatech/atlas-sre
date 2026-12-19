/**
 * Quem fez uma ação humana numa missão (intervenção, aprovação). Os dados gravam só "operador";
 * o nome vem da conta da entrada (quando houver) ou do operador da configuração do pacote. Pura.
 */
export function quemAgiu(evento: { conta?: string | null }, operadorDaConfig: string | null | undefined, eu: string | null): string {
  if (evento.conta) return evento.conta === eu ? "Você" : evento.conta;
  const op = String(operadorDaConfig ?? "").trim();
  return op || "o operador";
}
