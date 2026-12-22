/**
 * Pedido de missão entre pacotes: um pacote pede, uma pessoa aprova num cartão, e a missão abre no destino.
 * O que passa de um lado ao outro é o pedido aprovado; o destino não enxerga a origem, nem a origem o destino.
 * A entrega em si é da entrada (src/entrada/entregas.ts); aqui ficam as regras. Puro.
 */
import { AUTONOMIAS, modoAtual } from "./autonomia.ts";
import { limitarAutonomia, ORDEM_AUTONOMIA } from "./tripulacao.ts";
import { pareceSegredo } from "./segredos.ts";

/** Os modos que um pedido pode ter. O "livre" fica fora: só a pessoa o escolhe, na tela. */
export const MODOS_DE_PEDIDO = ["leitura", "plano", "propoe", "aceita-edicoes", "auto"];
export const PEDIDO_MAX = 8000;
/** Por quanto tempo uma aprovação vale para entregar (o destino pode estar reiniciando). */
export const PRAZO_ENTREGA_MS = 30 * 60_000;
/** A categoria do cartão deste pedido em atlas.aprovacoes. */
export const CATEGORIA_PEDIDO = "missao-em-pacote";

export interface PedidoConferido { agente: string; agente_nome: string; modo: string; modo_nome: string; pedido: string }
/** O que o cartão mostra, e o que é entregue depois de aprovado. */
export interface PedidoDeMissao extends PedidoConferido { pacote: string; pacote_nome: string; chave?: string }
/** De onde veio o pedido, para a trilha do destino. O Mensageiro (issue #15) entra aqui com o tipo dele. */
export type OrigemDoPedido = { tipo: "outro-pacote"; pacote: string; pacote_nome: string; missao: number | null } | { tipo: "terminal"; terminal: string; conta: string };

type Erro = { ok: false; erro: string };
const nao = (erro: string): Erro => ({ ok: false, erro });

// O que não se desenha na tela: controles (menos tabulação e quebra de linha), formatação e direção, caracteres que o
// Unicode manda ignorar, o espaço em braille e metade de um par. O cartão mostraria um texto e o agente leria outro.
const INVISIVEIS = /[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]|(?![\t\n])\p{Cc}/u;
// Dentro de um emoji, o conector e o seletor de variação fazem parte do desenho.
const LIGA_EMOJI = /(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d(?=\p{Extended_Pictographic})|(?<=\p{Emoji})\ufe0f/gu;
export const temInvisivel = (t: string) => INVISIVEIS.test(t.replace(LIGA_EMOJI, ""));
const MSG_INVISIVEL = "o texto tem caracteres invisíveis, que não apareceriam no cartão; escreva de novo sem eles";

/** Confere um pedido contra a equipe do destino e diz o modo que vai valer (o teto do agente só restringe). */
/** O texto como vai aparecer no cartão e chegar ao agente: inteiro, sem nada invisível. */
export function conferirTexto(v: unknown): { ok: true; texto: string } | Erro {
  const texto = String(v ?? "").replace(/\r\n/g, "\n").trim();
  if (!texto) return nao("escreva o pedido");
  // Invisible first, at any length: a long text must not skip this check.
  if (temInvisivel(texto)) return nao(MSG_INVISIVEL.replace("o texto", "o pedido"));
  if (texto.length > PEDIDO_MAX) return nao(`o pedido tem ${texto.length} caracteres e o limite é ${PEDIDO_MAX}; resuma, porque o Atlas não corta o texto`);
  return { ok: true, texto };
}

/** The reason that goes with a request between packages: short, visible, and never a secret. Empty: no reason. */
export function conferirMotivo(v: unknown): { ok: true; texto: string | null } | Erro {
  const texto = String(v ?? "").replace(/\r\n/g, "\n").trim();
  if (!texto) return { ok: true, texto: null };
  if (temInvisivel(texto)) return nao(MSG_INVISIVEL.replace("o texto", "o motivo"));
  if (texto.length > 500) return nao(`o motivo tem ${texto.length} caracteres e o limite é 500`);
  const s = pareceSegredo(texto);
  if (s) return nao(`o motivo parece conter um segredo (${s})`);
  return { ok: true, texto };
}

/** With `jaLimitado` (on delivery), the mode is the one the card showed, already limited by the ceiling. A card from
 * before an update may carry a retired mode. Never "livre". */
export function conferirPedido(b: { agente?: unknown; modo?: unknown; pedido?: unknown }, agentes: { id: string; nome: string; autonomiaMax?: string }[], o: { jaLimitado?: boolean } = {}): ({ ok: true } & PedidoConferido) | Erro {
  const t = conferirTexto(b?.pedido);
  if (!t.ok) return t;
  const pedido = t.texto;
  const pedidoModo = String(b?.modo || "propoe"), modo = o.jaLimitado ? modoAtual(pedidoModo) : pedidoModo;
  if (modo === "livre") return nao('o modo "livre" não pode ser pedido por aqui: só a pessoa o escolhe, na tela da missão');
  if (!(o.jaLimitado ? ORDEM_AUTONOMIA : MODOS_DE_PEDIDO).includes(modo)) return nao(`modo desconhecido; use ${MODOS_DE_PEDIDO.join(", ")}`);
  const ag = agentes.find((a) => a.id === String(b?.agente ?? "").trim().replace(/^@/, ""));
  if (!ag) return nao(`o pacote não tem esse agente. Os que ele tem: ${agentes.map((a) => `@${a.id} (${a.nome})`).join(", ") || "nenhum ainda"}`);
  const vale = limitarAutonomia(modo, ag.autonomiaMax);
  return { ok: true, agente: ag.id, agente_nome: ag.nome, modo: vale, modo_nome: AUTONOMIAS[vale] ?? vale, pedido };
}

/** Uma aprovação abre no máximo uma missão: a chave é única no destino. O identificador gravado no cartão não se repete
 * se o pacote de origem for reinstalado (o número da aprovação, sim); o cartão antigo, sem ele, usa o número. */
export const chaveDoPedido = (origem: string, cartao: string | number) => `${origem}:${cartao}`;

/** Aprovar com um motivo escrito: no cartão de missão em pacote, a ressalva não chegaria ao agente, então só negar. */
// The Mensageiro cards that send something exactly as shown (src/core/mensageiro.ts, CARTAO).
const SO_NEGAR_COM_MOTIVO = new Set([CATEGORIA_PEDIDO, "mensageiro-ida", "mensageiro-pedido", "mensageiro-resposta"]);
export function decisaoRecusada(categoria: string | null | undefined, decisao: string, observacao: unknown): string | null {
  return SO_NEGAR_COM_MOTIVO.has(String(categoria)) && decisao !== "negar" && String(observacao ?? "").trim()
    ? "este cartão abre exatamente o pedido mostrado: uma ressalva não chegaria ao agente. Para mudar algo, negue com o motivo" : null;
}

/** O cartão lido do banco da origem pode ser entregue agora? */
export function aprovacaoEntregavel(a: { ferramenta?: string | null; categoria?: string | null; estado?: string; conta?: string | null; decidida_em?: Date | string | null; pedido?: PedidoDeMissao | null } | undefined, agora = new Date()):
  { ok: true; conta: string; pedido: PedidoDeMissao } | Erro {
  // Só o cartão do Copiloto vai para outro pacote; o de um terminal é concluído pelo próprio core (pedidos-banco.ts).
  if (!a || a.categoria !== CATEGORIA_PEDIDO || !a.pedido || (a.ferramenta && a.ferramenta !== "atlas_abrir_missao")) return nao("esta aprovação não é de um pedido de missão");
  if (a.estado !== "aprovada") return nao("este pedido não foi aprovado");
  if (!a.conta) return nao("a aprovação veio sem conta, e sem ela não sei a quais pacotes a pessoa tem acesso");
  const quando = a.decidida_em ? new Date(a.decidida_em).getTime() : 0;
  if (agora.getTime() - quando > PRAZO_ENTREGA_MS) return nao("a aprovação tem mais de 30 minutos; peça de novo");
  return { ok: true, conta: a.conta, pedido: a.pedido };
}
