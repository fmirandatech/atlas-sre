/**
 * Rotas internas do pedido de missão entre pacotes. Só a entrada as chama, com o segredo do pacote: o servidor
 * confere o segredo, e a entrada não repassa /interno ao navegador (src/entrada/rotear.ts). Sem isso, alguém
 * logado abriria uma missão "já aprovada" sem cartão.
 */
import { aprovacaoEntregavel, conferirPedido, type OrigemDoPedido, type PedidoDeMissao } from "./pedidos.ts";

export interface DepsPedidos {
  agentes: () => { id: string; nome: string; autonomiaMax?: string }[];
  aprovacao: (id: number) => Promise<{ categoria?: string; estado?: string; conta?: string | null; decidida_em?: Date | null; missao_id?: number | string | null; pedido?: PedidoDeMissao | null } | undefined>;
  missaoDaChave: (chave: string) => Promise<number | null>;
  /** Com a chave repetida, devolve a missão que já existe. */
  criarMissao: (n: { pedido: string; agente: string; autonomia: string; origem: string; pedido_chave: string }) => Promise<number>;
  /** Registra na trilha da missão, uma vez só, de onde o pedido veio. */
  anotarPedido: (missao: number, dados: Record<string, unknown>) => Promise<void>;
}
type Resposta = { status: number; corpo: unknown };
const RE_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

function lerOrigem(o: any): OrigemDoPedido | null {
  if (o?.tipo !== "outro-pacote" || !RE_ID.test(String(o.pacote ?? ""))) return null;
  return { tipo: o.tipo, pacote: o.pacote, pacote_nome: String(o.pacote_nome ?? o.pacote).slice(0, 100), missao: Number(o.missao) || null };
}

/** null: a rota não é daqui. */
export async function pedidoInterno(d: DepsPedidos, metodo: string, caminho: string, b: any): Promise<Resposta | null> {
  if (metodo === "POST" && caminho === "/interno/pedidos/conferir") {
    const { ok, ...r } = conferirPedido(b, d.agentes());
    return { status: ok ? 200 : 400, corpo: r };
  }
  const ap = caminho.match(/^\/interno\/pedidos\/aprovado\/(\d{1,15})$/);
  if (metodo === "GET" && ap) {
    const a = await d.aprovacao(Number(ap[1]));
    const { ok, ...r } = aprovacaoEntregavel(a);
    return { status: ok ? 200 : 409, corpo: ok ? { ...r, missao: Number(a!.missao_id) || null } : r };
  }
  if (metodo === "POST" && caminho === "/interno/pedidos") {
    const chave = String(b?.chave ?? ""), origem = lerOrigem(b?.origem), aprovacao = Number(b?.aprovacao);
    if (!/^[a-z0-9-]{1,41}:\d{1,15}$/.test(chave) || !origem || !Number.isInteger(aprovacao)) return { status: 400, corpo: { erro: "pedido sem origem ou sem aprovação" } };
    // Já aberta (a resposta anterior se perdeu): vale a missão que existe, mesmo que o agente tenha saído do pacote.
    const ja = await d.missaoDaChave(chave);
    if (ja) {
      await d.anotarPedido(ja, { sentido: "recebido", origem, agente: String(b.agente ?? ""), modo: String(b.modo ?? ""), aprovacao });
      return { status: 201, corpo: { id: ja } };
    }
    const c = conferirPedido(b, d.agentes());
    if (!c.ok) return { status: 400, corpo: { erro: c.erro } };
    const id = await d.criarMissao({ pedido: c.pedido, agente: c.agente, autonomia: c.modo, origem: origem.tipo, pedido_chave: chave });
    await d.anotarPedido(id, { sentido: "recebido", origem, agente: c.agente, agente_nome: c.agente_nome, modo: c.modo, modo_nome: c.modo_nome, aprovacao });
    return { status: 201, corpo: { id: Number(id) } };
  }
  return null;
}
