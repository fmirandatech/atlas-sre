/**
 * As ferramentas que a LLM do terminal recebe (servidor MCP do programa atlas). Cada uma vira uma rota fixa da
 * entrada, com a chave da conta. Ler é livre; abrir ou responder vira um cartão no Atlas e espera a pessoa.
 * Numa sessão assumida de uma missão (ATLAS_SESSAO_PACOTE), vale a regra da conversa daquele pacote: lê só ele; em
 * outro, abre missão e recebe só o número e o link.
 */
export type Cliente = (metodo: "GET" | "POST", rota: string, corpo?: unknown) => Promise<{ status: number; corpo: any }>;
export interface Opcoes {
  sessaoPacote: string | null; pastaAtual: string | null;
  /** null: o cliente não acompanha progresso (pode desistir em 60 s); aí não se espera o cartão. */
  esperar: (ms: number) => Promise<void>; progresso: ((mensagem: string) => void) | null;
  prazoMs?: number; intervaloMs?: number; agora?: () => number;
}

const PRAZO = 10 * 60_000;
const p = (v: unknown) => encodeURIComponent(String(v ?? ""));
const erro = (r: { status: number; corpo: any }) => `Não foi possível: ${r.corpo?.erro ?? `a entrada respondeu ${r.status}`}.`;

export function ferramentasDoTerminal(cliente: Cliente, o: Opcoes): Record<string, (a: any) => Promise<string>> {
  const agora = o.agora ?? Date.now;
  const soOProprio = (pacote: unknown) => o.sessaoPacote && String(pacote) !== o.sessaoPacote
    ? `Esta é a conversa de uma missão do pacote ${o.sessaoPacote}: ela só lê o próprio pacote. Em outro pacote, use atlas_abrir_missao, que devolve só o número e o link.` : null;
  // Na sessão assumida, o que vem de outro pacote volta reduzido: o estado e o link, nunca o texto de lá.
  const deOutro = (pacote: unknown) => !!o.sessaoPacote && String(pacote) !== o.sessaoPacote;
  const ler = async (rota: string) => { const r = await cliente("GET", rota); return r.status === 200 ? JSON.stringify(r.corpo, null, 1) : erro(r); };

  /** Manda o pedido e espera o cartão (até 10 minutos, com progresso); depois disso, devolve o número para consultar. */
  async function pedirEEsperar(pacote: string, corpo: object): Promise<{ texto: string; final?: any }> {
    const r = await cliente("POST", `/entrada/terminal/pacotes/${p(pacote)}/pedidos`, corpo);
    if (r.status !== 201) return { texto: deOutro(pacote) ? `O pacote ${pacote} recusou o pedido.` : erro(r) };
    const n = r.corpo.pedido, fim = agora() + (o.prazoMs ?? PRAZO);
    if (!o.progresso) return { texto: `Pedido ${n} criado: espera a aprovação de uma pessoa no Atlas (${r.corpo.aprovar_em}). Avise a pessoa e consulte com atlas_pedido (pacote ${pacote}, pedido ${n}).` };
    let avisado = 0;
    while (agora() < fim) {
      if (agora() - avisado >= 20_000 || !avisado) { o.progresso!(`Esperando a aprovação no cartão do Atlas: ${r.corpo.aprovar_em}`); avisado = agora() || 1; }
      await o.esperar(o.intervaloMs ?? 3000);
      const e = await cliente("GET", `/entrada/terminal/pacotes/${p(pacote)}/pedidos/${n}`);
      if (e.status === 200 && !["pendente", "assumido"].includes(e.corpo.estado)) return { texto: "", final: e.corpo };
    }
    return { texto: `O pedido ${n} espera a aprovação de uma pessoa no cartão do Atlas (${r.corpo.aprovar_em}). Avise a pessoa e consulte depois com atlas_pedido (pacote ${pacote}, pedido ${n}).` };
  }
  const desfecho = (x: any, pacote: string, aberta: (x: any) => string) =>
    deOutro(pacote) && x.estado !== "aberta" ? `O pedido ${x.id ?? ""} no pacote ${pacote} terminou como: ${x.estado}.`
    : x.estado === "negada" ? "A pessoa negou o pedido no cartão. Pergunte o que ela prefere."
      : x.estado === "expirada" ? "O cartão expirou sem resposta. Pergunte à pessoa se ainda quer."
      : x.estado === "falhou" ? `A pessoa aprovou, mas não foi possível: ${x.motivo ?? "erro sem detalhe"}.`
      : aberta(x);

  return {
    async atlas_pacotes() {
      const r = await cliente("GET", "/entrada/terminal/pacotes");
      if (r.status !== 200) return erro(r);
      return r.corpo.pacotes.map((x: any) => `- ${x.id} (${x.nome})${x.id === o.pastaAtual ? ": é o pacote desta pasta" : ""}`).join("\n") || "A conta não tem nenhum pacote.";
    },
    async atlas_agentes({ pacote }) { return soOProprio(pacote) ?? ler(`/entrada/terminal/pacotes/${p(pacote)}/agentes`); },
    async atlas_missoes({ pacote }) { return soOProprio(pacote) ?? ler(`/entrada/terminal/pacotes/${p(pacote)}/missoes`); },
    async atlas_ler_missao({ pacote, missao }) { return soOProprio(pacote) ?? ler(`/entrada/terminal/pacotes/${p(pacote)}/missoes/${p(missao)}`); },
    async atlas_abrir_missao({ pacote, agente, pedido, modo }) {
      const r = await pedirEEsperar(String(pacote), { tipo: "abrir", agente, pedido, ...(modo ? { modo } : {}) });
      if (!r.final) return r.texto;
      return desfecho(r.final, String(pacote), (x) => `Missão ${x.missao_id} aberta em ${pacote}: ${x.link}. ${o.sessaoPacote && o.sessaoPacote !== String(pacote)
        ? "O andamento fica na tela daquele pacote." : "Acompanhe com atlas_ler_missao, ou pela tela."}`);
    },
    async atlas_responder_missao({ pacote, missao, mensagem }) {
      const recusa = soOProprio(pacote); if (recusa) return recusa;
      const r = await pedirEEsperar(String(pacote), { tipo: "mensagem", missao: Number(missao), pedido: mensagem });
      if (!r.final) return r.texto;
      return desfecho(r.final, String(pacote), (x) => `Mensagem entregue à missão ${x.missao_id}: ${x.link}.`);
    },
    async atlas_pedido({ pacote, pedido }) {
      const r = await cliente("GET", `/entrada/terminal/pacotes/${p(pacote)}/pedidos/${p(pedido)}`);
      if (r.status !== 200) return deOutro(pacote) ? `Não foi possível consultar o pedido ${pedido} no pacote ${pacote}.` : erro(r);
      if (["pendente", "assumido"].includes(r.corpo.estado)) return `O pedido ${pedido} ainda espera a aprovação de uma pessoa.`;
      return desfecho(r.corpo, String(pacote), (x) => `${x.tipo === "abrir" ? "Missão aberta" : "Mensagem entregue"}: missão ${x.missao_id}, ${x.link}.`);
    },
  };
}
