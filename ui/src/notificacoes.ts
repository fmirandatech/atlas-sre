/**
 * Sino de notificações: junta as contagens de cada pacote do registro. Só nomes e números;
 * nada de conteúdo de outro pacote. Funções puras, testadas.
 */
export interface Contagens { aguardando: number; rodando: number; concluidas_24h: number }
export interface ItemSino extends Contagens { id: string; nome: string; fora: boolean }

export function juntarContagens(r: Array<{ pacote: { id: string; nome: string }; contagens: Contagens | null }>): { total: number; itens: ItemSino[] } {
  const itens = r.map(({ pacote, contagens }) => contagens
    ? { id: pacote.id, nome: pacote.nome, ...contagens, fora: false }
    : { id: pacote.id, nome: pacote.nome, aguardando: 0, rodando: 0, concluidas_24h: 0, fora: true });
  return { total: itens.reduce((s, i) => s + i.aguardando, 0), itens };
}

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** A linha do sino para um pacote: nome e números, nunca títulos. */
export function linhaDoPacote(i: ItemSino): string {
  if (i.fora) return `${i.nome} · fora do ar`;
  const partes: string[] = [];
  if (i.aguardando) partes.push(plural(i.aguardando, "aprovação aguardando", "aprovações aguardando"));
  if (i.rodando) partes.push(plural(i.rodando, "missão rodando", "missões rodando"));
  if (!partes.length && i.concluidas_24h) partes.push(`${plural(i.concluidas_24h, "missão concluída", "missões concluídas")} nas últimas 24 h`);
  return `${i.nome} · ${partes.length ? partes.join(" · ") : "nada pendente"}`;
}
