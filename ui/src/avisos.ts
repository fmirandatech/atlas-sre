/**
 * Avisos de "precisa de você": bipe e notificação do sistema quando um agente pede permissão, e o número
 * de pedidos no título da aba. A notificação só aparece com a aba fora de foco; clicar nela abre a missão.
 */
export interface Aviso { titulo: string; corpo: string; destino: string }

/** O evento da transmissão que pede um aviso: um pedido novo de permissão ou de aprovação. Pura. */
export function avisoDoEvento(e: { tipo: string; missao_id: string | number; dados?: any }): Aviso | null {
  if (e.tipo !== "aprovacao" || e.dados?.estado !== "pendente") return null;
  return { titulo: `Missão ${e.missao_id} pede permissão`, corpo: String(e.dados?.resumo ?? "um pedido espera você no Atlas").slice(0, 200), destino: `#missao-${e.missao_id}` };
}

/** O cartão sem missão (o pedido de um terminal para abrir uma missão): avisa e leva à Central. Pura. */
export function avisoDoPedido(d: { resumo: string; terminal: string; conta: string }): Aviso {
  return { titulo: `O terminal ${d.terminal} (conta ${d.conta}) pede aprovação`, corpo: String(d.resumo).slice(0, 200), destino: "#ponte" };
}

/** "(n) título" quando há pedidos esperando; o título limpo quando não há. Pura. */
export function tituloComPendentes(titulo: string, n: number): string {
  const limpo = titulo.replace(/^\(\d+\)\s*/, "");
  return n > 0 ? `(${n}) ${limpo}` : limpo;
}

/** Notificação do sistema (aba fora de foco). Clicar traz a aba e abre o destino. */
export function notificar(a: Aviso): void {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted" || document.hasFocus()) return;
    const n = new Notification(a.titulo, { body: a.corpo, tag: a.destino });
    n.onclick = () => { window.focus(); location.hash = a.destino; n.close(); };
  } catch { /* sem notificação: o bipe e o título já avisam */ }
}

/** Pede a permissão de notificação no primeiro clique do operador (o navegador exige um gesto). */
export function pedirNotificacaoNoPrimeiroClique(): void {
  try {
    if (!("Notification" in window) || Notification.permission !== "default") return;
    const f = () => { void Notification.requestPermission(); removeEventListener("click", f); };
    addEventListener("click", f, { once: true });
  } catch { /* navegador sem notificação */ }
}
