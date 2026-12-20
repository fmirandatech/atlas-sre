/**
 * Pedido de missão entre pacotes: um pacote pede, uma pessoa aprova num cartão, e a missão abre no destino.
 * O que passa de um lado ao outro é o pedido aprovado; o destino não enxerga a origem, nem a origem o destino.
 * A entrega em si é da entrada (src/entrada/entregas.ts); aqui ficam as regras. Puro.
 */
import { AUTONOMIAS } from "./autonomia.ts";
import { limitarAutonomia } from "./tripulacao.ts";

/** Os modos que um pedido pode ter. O "livre" fica fora: só a pessoa o escolhe, na tela. */
export const MODOS_DE_PEDIDO = ["leitura", "plano", "propoe", "aceita-edicoes", "auto"];
export const PEDIDO_MAX = 8000;
/** Por quanto tempo uma aprovação vale para entregar (o destino pode estar reiniciando). */
export const PRAZO_ENTREGA_MS = 30 * 60_000;
/** A categoria do cartão deste pedido em atlas.aprovacoes. */
export const CATEGORIA_PEDIDO = "missao-em-pacote";

export interface PedidoConferido { agente: string; agente_nome: string; modo: string; modo_nome: string; pedido: string }
/** O que o cartão mostra, e o que é entregue depois de aprovado. */
export interface PedidoDeMissao extends PedidoConferido { pacote: string; pacote_nome: string }
/** De onde veio o pedido, para a trilha do destino. O Mensageiro (issue #15) entra aqui com o tipo dele. */
export interface OrigemDoPedido { tipo: "outro-pacote"; pacote: string; pacote_nome: string; missao: number | null }

type Erro = { ok: false; erro: string };
const nao = (erro: string): Erro => ({ ok: false, erro });

// Controles (menos tabulação e quebra de linha), marcas de direção e caracteres sem desenho: o cartão mostraria um
// texto e o agente leria outro. O conector dos emojis compostos (U+200D) passa.
const INVISIVEIS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/u;

/** Confere um pedido contra a equipe do destino e diz o modo que vai valer (o teto do agente só restringe). */
export function conferirPedido(b: { agente?: unknown; modo?: unknown; pedido?: unknown }, agentes: { id: string; nome: string; autonomiaMax?: string }[]): ({ ok: true } & PedidoConferido) | Erro {
  const pedido = String(b?.pedido ?? "").replace(/\r\n/g, "\n").trim();
  if (!pedido) return nao("escreva o pedido da missão");
  if (pedido.length > PEDIDO_MAX) return nao(`o pedido tem ${pedido.length} caracteres e o limite é ${PEDIDO_MAX}; resuma, porque o Atlas não corta o texto`);
  if (INVISIVEIS.test(pedido)) return nao("o pedido tem caracteres invisíveis, que não apareceriam no cartão; escreva de novo sem eles");
  const modo = String(b?.modo || "propoe");
  if (modo === "livre") return nao('o modo "livre" não pode ser pedido por aqui: só a pessoa o escolhe, na tela da missão');
  if (!MODOS_DE_PEDIDO.includes(modo)) return nao(`modo desconhecido; use ${MODOS_DE_PEDIDO.join(", ")}`);
  const ag = agentes.find((a) => a.id === String(b?.agente ?? "").trim().replace(/^@/, ""));
  if (!ag) return nao(`o pacote não tem esse agente. Os que ele tem: ${agentes.map((a) => `@${a.id} (${a.nome})`).join(", ") || "nenhum ainda"}`);
  const vale = limitarAutonomia(modo, ag.autonomiaMax);
  return { ok: true, agente: ag.id, agente_nome: ag.nome, modo: vale, modo_nome: AUTONOMIAS[vale] ?? vale, pedido };
}

/** Uma aprovação abre no máximo uma missão: a chave é única no destino. */
export const chaveDoPedido = (origem: string, aprovacao: number) => `${origem}:${aprovacao}`;

/** O cartão lido do banco da origem pode ser entregue agora? */
export function aprovacaoEntregavel(a: { categoria?: string | null; estado?: string; conta?: string | null; decidida_em?: Date | string | null; pedido?: PedidoDeMissao | null } | undefined, agora = new Date()):
  { ok: true; conta: string; pedido: PedidoDeMissao } | Erro {
  if (!a || a.categoria !== CATEGORIA_PEDIDO || !a.pedido) return nao("esta aprovação não é de um pedido de missão");
  if (a.estado !== "aprovada") return nao("este pedido não foi aprovado");
  if (!a.conta) return nao("a aprovação veio sem conta, e sem ela não sei a quais pacotes a pessoa tem acesso");
  const quando = a.decidida_em ? new Date(a.decidida_em).getTime() : 0;
  if (agora.getTime() - quando > PRAZO_ENTREGA_MS) return nao("a aprovação tem mais de 30 minutos; peça de novo");
  return { ok: true, conta: a.conta, pedido: a.pedido };
}
