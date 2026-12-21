/**
 * Pedidos do terminal no banco do pacote: o cartão sem missão (ou na missão, para uma mensagem), a conclusão quando
 * a pessoa aprova, a retomada depois de um reinício e o prazo de 24 horas. A missão nasce por criarMissao() com a
 * chave "terminal:<pedido>": concluir de novo nunca abre outra.
 */
import { CATEGORIA_PEDIDO, conferirPedido } from "./pedidos.ts";
import type { CartaoDoTerminal } from "./terminal-rotas.ts";
import { comConta } from "./conta-atual.ts";
import { registrarEvento } from "./eventos.ts";

type Q = <T = any>(sql: string, p?: any[]) => Promise<T[]>;
export interface DepsConcluir {
  agentes: () => { id: string; nome: string; autonomiaMax?: string }[];
  criarMissao: (n: { pedido: string; agente: string; autonomia: string; origem: string; pedido_chave: string }) => Promise<number>;
  /** Manda a mensagem à missão rodando ou a continua; false se nenhum dos dois deu. */
  mandarMensagem: (missao: number, texto: string) => Promise<boolean>;
}
export const PRAZO_CARTAO = "24 hours";

export async function criarPedido(q: Q, p: { tipo: "abrir" | "mensagem"; conta: string; terminal: string; missao: number | null; resumo: string; cartao: CartaoDoTerminal }): Promise<{ id: number; aprovacao: number }> {
  // O mesmo pedido de novo (a CLI desistiu de esperar e repetiu) enquanto o cartão espera: vale o cartão que já existe.
  const [ja] = await q<any>(
    `SELECT p.id, p.aprovacao_id FROM atlas.pedidos p JOIN atlas.aprovacoes a ON a.id=p.aprovacao_id
      WHERE p.conta_pediu=$1 AND p.cartao=$2::jsonb AND p.estado='pendente' AND a.estado='pendente' AND p.criado_em > now() - interval '30 minutes'
      ORDER BY p.id DESC LIMIT 1`, [p.conta, JSON.stringify(p.cartao)]);
  if (ja) return { id: Number(ja.id), aprovacao: Number(ja.aprovacao_id) };
  const [a] = await q<any>(
    `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, comando, classe, categoria, pedido) VALUES ($1,'terminal',$2,$3,'local',$4,$5) RETURNING id`,
    [p.missao, p.resumo, p.cartao.pedido, CATEGORIA_PEDIDO, JSON.stringify(p.cartao)]);
  const [r] = await q<any>(
    `INSERT INTO atlas.pedidos (tipo, origem, conta_pediu, aprovacao_id, missao_alvo, cartao) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [p.tipo, JSON.stringify({ tipo: "terminal", terminal: p.terminal, conta: p.conta }), p.conta, a.id, p.missao, JSON.stringify(p.cartao)]);
  // Mensagem a uma missão: o cartão aparece na conversa dela (e o aviso sai pela transmissão).
  if (p.missao) await comConta(p.conta, () => registrarEvento(q, p.missao!, "aprovacao", { id: Number(a.id), estado: "pendente", ferramenta: "terminal", resumo: p.resumo }, "terminal"));
  return { id: Number(r.id), aprovacao: Number(a.id) };
}

export async function lerPedido(q: Q, id: number, conta: string) {
  const [p] = await q<any>(`SELECT id, tipo, estado, missao_id, motivo FROM atlas.pedidos WHERE id=$1 AND conta_pediu=$2`, [id, conta]);
  return p ? { id: Number(p.id), tipo: p.tipo, estado: p.estado, missao_id: p.missao_id ? Number(p.missao_id) : null, motivo: p.motivo } : null;
}

/** Depois da decisão sobre o cartão (e na partida do core): conclui o pedido daquela aprovação, se houver. */
export async function concluirPedido(q: Q, d: DepsConcluir, aprovacao: number, retomando = false): Promise<void> {
  const [p] = await q<any>(
    `SELECT p.*, a.estado AS decisao, a.conta AS quem FROM atlas.pedidos p JOIN atlas.aprovacoes a ON a.id=p.aprovacao_id
      WHERE a.id=$1 AND p.estado IN ('pendente','assumido')`, [aprovacao]);
  if (!p || p.decisao === "pendente") return;
  // Só quem muda o estado registra na trilha: duas conclusões ao mesmo tempo deixam uma linha só.
  const fim = async (estado: string, extra: { motivo?: string; missao?: number } = {}) => {
    const [mudou] = await q(`UPDATE atlas.pedidos SET estado=$2, motivo=$3, missao_id=COALESCE($4, missao_id), concluido_em=now() WHERE id=$1 AND estado IN ('pendente','assumido') RETURNING id`, [p.id, estado, extra.motivo ?? null, extra.missao ?? null]);
    if (!mudou) return;
    // A decisão sobre o cartão entra na trilha do terminal, com a conta de quem decidiu.
    await registrarTrilhaDoTerminal(q, { conta: p.quem ?? p.conta_pediu, terminal: p.origem?.terminal ?? "terminal", ferramenta: "decisão", entrada: { pedido: Number(p.id), aprovacao },
      resumo: `pedido ${p.id}: ${estado}${extra.missao ? `, missão ${extra.missao}` : ""}${extra.motivo ? ` (${extra.motivo})` : ""}`, erro: estado === "falhou" });
  };
  if (p.decisao !== "aprovada") return void await fim(p.decisao === "negada" ? "negada" : "expirada");
  // Só uma conclusão assume o pedido. Na partida do core, um "assumido" que ficou pela metade é retomado: abrir é
  // seguro pela chave; uma mensagem pode, nesse caso raro, chegar duas vezes.
  const [vez] = await q(`UPDATE atlas.pedidos SET estado='assumido', conta_aprovou=$2 WHERE id=$1 AND (estado='pendente' OR ($3 AND estado='assumido')) RETURNING id`, [p.id, p.quem, retomando]);
  if (!vez) return;
  // Uma mensagem que ficou pela metade não é reenviada (chegaria duas vezes): a pessoa confere a missão.
  if (retomando && p.estado === "assumido" && p.tipo === "mensagem") return void await fim("falhou", { motivo: "o Atlas reiniciou no meio da entrega; confira na missão se a mensagem chegou" });
  const c: CartaoDoTerminal = p.cartao;
  try {
    if (p.tipo === "abrir") {
      // Confere de novo: o agente pode ter saído do pacote, ou o teto dele ter baixado, desde o pedido.
      const v = conferirPedido({ agente: c.agente, modo: c.modo, pedido: c.pedido }, d.agentes(), { jaLimitado: true });
      if (!v.ok) return void await fim("falhou", { motivo: v.erro });
      const id = await comConta(p.quem, () => d.criarMissao({ pedido: v.pedido, agente: v.agente, autonomia: v.modo, origem: "terminal", pedido_chave: `terminal:${p.id}` }));
      await anotarRecebido(q, id, { sentido: "recebido", origem: p.origem, agente: v.agente, agente_nome: v.agente_nome, modo: v.modo, modo_nome: v.modo_nome, aprovacao }, p.quem, "terminal");
      return void await fim("aberta", { missao: id });
    }
    const [m] = await q<any>(`SELECT autonomia FROM atlas.missoes WHERE id=$1`, [p.missao_alvo]);
    if (!m) return void await fim("falhou", { motivo: "a missão não existe mais" });
    if (m.autonomia === "livre") return void await fim("falhou", { motivo: 'a missão passou para o modo "livre": a mensagem não foi entregue' });
    const ok = await comConta(p.quem, () => d.mandarMensagem(Number(p.missao_alvo), c.pedido));
    await fim(ok ? "entregue" : "falhou", ok ? { missao: Number(p.missao_alvo) } : { motivo: "a missão não está rodando e o motor dela não permite continuar" });
  } catch (e: any) {
    await fim("falhou", { motivo: String(e?.message ?? e).slice(0, 300) });
  }
}

/** Na partida do core: conclui o que foi decidido enquanto ele estava fora (ou no meio de concluir). */
export async function retomarPedidos(q: Q, d: DepsConcluir): Promise<void> {
  const l = await q<any>(`SELECT p.aprovacao_id FROM atlas.pedidos p JOIN atlas.aprovacoes a ON a.id=p.aprovacao_id WHERE p.estado IN ('pendente','assumido') AND a.estado <> 'pendente' ORDER BY p.id`);
  for (const x of l) await concluirPedido(q, d, Number(x.aprovacao_id), true);
}

/** Cartão do terminal sem resposta em 24 horas expira; e o pedido cujo cartão saiu de "pendente" por outro caminho
 * (a missão foi interrompida, por exemplo) é concluído com ele. */
export async function expirarPedidos(q: Q, d: DepsConcluir): Promise<void> {
  const orfaos = await q<any>(`SELECT p.aprovacao_id FROM atlas.pedidos p JOIN atlas.aprovacoes a ON a.id=p.aprovacao_id WHERE p.estado='pendente' AND a.estado <> 'pendente'`);
  for (const x of orfaos) await concluirPedido(q, d, Number(x.aprovacao_id));
  const l = await q<any>(
    `UPDATE atlas.aprovacoes a SET estado='expirada', decidida_em=now(), observacao='sem resposta em 24 horas'
       FROM atlas.pedidos p WHERE p.aprovacao_id=a.id AND a.estado='pendente' AND a.pedida_em < now() - $1::interval RETURNING a.id`, [PRAZO_CARTAO]);
  for (const x of l) await concluirPedido(q, d, Number(x.id));
}

/** De onde veio o pedido, na trilha da missão aberta: uma vez só, mesmo com entregas ao mesmo tempo (índice único). */
export async function anotarRecebido(q: Q, missao: number, dados: Record<string, unknown>, conta: string | null, agente: string | null = null): Promise<void> {
  await q(`INSERT INTO atlas.eventos (missao_id, tipo, agente, dados, conta) VALUES ($1, 'pedido', $2, $3, $4)
           ON CONFLICT (missao_id) WHERE tipo='pedido' AND dados->>'sentido'='recebido' DO NOTHING`, [missao, agente, JSON.stringify(dados), conta]);
}

export async function registrarTrilhaDoTerminal(q: Q, x: { conta: string; terminal: string; ferramenta: string; entrada: unknown; resumo: string; erro: boolean }): Promise<void> {
  await q(`INSERT INTO atlas.trilha_terminal (conta, terminal, ferramenta, entrada, resumo, erro) VALUES ($1,$2,$3,$4,$5,$6)`,
    [x.conta, x.terminal.slice(0, 60), x.ferramenta, JSON.stringify(x.entrada ?? null), x.resumo.slice(0, 500), x.erro]);
}

export async function missoesParaOTerminal(q: Q) {
  return q(`SELECT id, titulo, estado, agente, autonomia, criada_em, terminada_em, custo_usd,
                   (SELECT count(*)::int FROM atlas.aprovacoes a WHERE a.missao_id=m.id AND a.estado='pendente') AS pendentes
              FROM atlas.missoes m ORDER BY id DESC LIMIT 30`);
}

/** O que o terminal lê de uma missão: o pedido, o estado, o resultado, os últimos textos do agente e o que espera alguém. */
export async function missaoParaOTerminal(q: Q, id: number) {
  const [m] = await q<any>(`SELECT id, titulo, estado, agente, autonomia, fase, pedido, resultado, erro, entrega, custo_usd, criada_em, terminada_em FROM atlas.missoes WHERE id=$1`, [id]);
  if (!m) return null;
  const textos = (await q<any>(`SELECT dados->>'texto' AS t FROM atlas.eventos WHERE missao_id=$1 AND tipo='texto' ORDER BY id DESC LIMIT 12`, [id])).map((x) => x.t).reverse();
  const pendentes = await q(`SELECT id, resumo, ferramenta, pedida_em FROM atlas.aprovacoes WHERE missao_id=$1 AND estado='pendente' ORDER BY id`, [id]);
  return { ...m, id: Number(m.id), ultimos_textos: textos.join("\n\n").slice(-6000), pendentes };
}
