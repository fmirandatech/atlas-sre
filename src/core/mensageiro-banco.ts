/**
 * Mensageiro (issue #15) in the package database. Origin side: atlas.mensageiro_enviados (what this package asked
 * and what came back). Destination side: atlas.mensageiro_recebidos (from the opening card to the reply card). Every
 * step is idempotent: delivering, concluding or restarting twice never opens two missions or sends a reply twice.
 * Pure rules live in mensageiro.ts.
 */
import { CARTAO, PRAZO_DESTINO, RESPOSTA_MAX, respostaDoResultado, respostaParaAOrigem, sugerirAgente, textoMarcado, type OrigemMensageiro } from "./mensageiro.ts";
import { conferirPedido, MODOS_DE_PEDIDO, temInvisivel } from "./pedidos.ts";
import { pareceSegredo } from "./segredos.ts";
import { comConta } from "./conta-atual.ts";
import { registrarEvento } from "./eventos.ts";

type Q = <T = any>(sql: string, p?: any[]) => Promise<T[]>;
export interface DepsMensageiro {
  agentes: () => { id: string; nome: string; cargo?: string | null; descricao?: string | null; autonomiaMax?: string }[];
  criarMissao: (n: { pedido: string; agente: string; autonomia: string; origem: string; pedido_chave: string }) => Promise<number>;
  /** Sends a message to the mission (running, or continuing it); false if neither worked. */
  mandarMensagem: (missao: number, texto: string) => Promise<boolean>;
  ativa: (missao: number) => boolean;
  podeContinuar: (missao: number) => Promise<boolean>;
}
const ESPERA = "1 minute", DESISTE = "7 days";

async function trilha(q: Q, x: { conta: string; quem: string; ferramenta: string; resumo: string; entrada?: unknown }) {
  await q(`INSERT INTO atlas.trilha_terminal (conta, terminal, ferramenta, entrada, resumo, erro, tipo) VALUES ($1,$2,$3,$4,$5,false,'mensageiro')`,
    [x.conta.slice(0, 80), x.quem.slice(0, 60), x.ferramenta, JSON.stringify(x.entrada ?? null), x.resumo.slice(0, 500)]);
}

// ---------------------------------------------------------------------------------------------------------------
// Origin (the package that asks)

/** After card 1 is approved: the request waits in the outbox until the entrada delivers it. */
export async function registrarIda(q: Q, p: { chave: string; pai: string | null; missao: number; aprovacao: number | null; destino: string; destino_nome: string; texto: string; motivo: string | null; conta: string }): Promise<number> {
  const [r] = await q<any>(
    `INSERT INTO atlas.mensageiro_enviados (chave, pai, missao_id, aprovacao_id, destino, destino_nome, texto, motivo, conta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (chave) DO UPDATE SET chave=EXCLUDED.chave RETURNING id`,
    [p.chave, p.pai, p.missao, p.aprovacao, p.destino, p.destino_nome, p.texto, p.motivo, p.conta]);
  await comConta(p.conta, () => registrarEvento(q, p.missao, "pedido", { sentido: "mensageiro-enviado", destino: p.destino, destino_nome: p.destino_nome, pedido: Number(r.id), pai: p.pai, aprovacao: p.aprovacao }, "atlas-mcp"));
  return Number(r.id);
}

export async function paraEnviar(q: Q, limite = 20) {
  return q<any>(`SELECT chave, destino FROM atlas.mensageiro_enviados WHERE estado='aprovado' AND proxima_em <= now() ORDER BY id LIMIT $1`, [limite]);
}

/** Delivered, or try again in a minute; after 7 days of failures, gives up as not delivered (and says so in the mission). */
export async function marcarEnvio(q: Q, chave: string, ok: boolean, motivo?: string, definitivo = false): Promise<void> {
  if (ok) {
    const [e] = await q<any>(`UPDATE atlas.mensageiro_enviados SET estado='enviado', atualizado_em=now() WHERE chave=$1 AND estado='aprovado' RETURNING id, missao_id, destino, destino_nome`, [chave]);
    if (e?.missao_id) await registrarEvento(q, Number(e.missao_id), "pedido", { sentido: "mensageiro-entregue", destino: e.destino, destino_nome: e.destino_nome, pedido: Number(e.id) }, "atlas-mcp");
    return;
  }
  const [r] = await q<any>(
    `UPDATE atlas.mensageiro_enviados SET tentativas=tentativas+1, proxima_em=now() + $2::interval, atualizado_em=now(),
       estado = CASE WHEN $5 OR criado_em < now() - $3::interval THEN 'nao_entregue' ELSE estado END, motivo_retorno = COALESCE($4, motivo_retorno)
     WHERE chave=$1 AND estado='aprovado' RETURNING estado, missao_id, destino_nome`, [chave, ESPERA, DESISTE, motivo ?? null, definitivo]);
  if (r?.estado === "nao_entregue" && r.missao_id) await registrarEvento(q, Number(r.missao_id), "pedido", { sentido: "mensageiro-retorno", estado: "nao_entregue", destino_nome: r.destino_nome, motivo: motivo ?? null }, "atlas-mcp");
}

/** What the entrada reads to deliver: only with card 1 approved. */
export async function lerIda(q: Q, chave: string) {
  const [r] = await q<any>(
    `SELECT e.chave, e.pai, e.texto, e.motivo, e.conta, e.missao_id, e.destino FROM atlas.mensageiro_enviados e
       LEFT JOIN atlas.aprovacoes a ON a.id=e.aprovacao_id
      WHERE e.chave=$1 AND e.estado IN ('aprovado','enviado') AND (e.aprovacao_id IS NULL OR a.estado='aprovada')`, [chave]);
  return r ? { chave: r.chave, pai: r.pai, texto: r.texto, motivo: r.motivo, conta: r.conta, missao: r.missao_id ? Number(r.missao_id) : null, destino: r.destino } : null;
}

const ORDEM_RETORNO: Record<string, number> = { aprovado: 0, enviado: 1, aberto: 2, negado: 3, expirado: 3, resposta_negada: 3, respondido: 3, nao_entregue: 3 };

/** What came back from the destination: the state, its reason and, when released, the reply. Moves forward only. */
export async function receberRetorno(q: Q, d: DepsMensageiro, r: { chave: string; estado: string; resposta: string | null; motivo: string | null; aprovou: string | null; pacote: string; pacote_nome: string }): Promise<boolean> {
  if (!(r.estado in ORDEM_RETORNO) || ["aprovado", "enviado", "nao_entregue"].includes(r.estado)) return false;
  const [e] = await q<any>(
    `UPDATE atlas.mensageiro_enviados SET estado=$2, resposta=COALESCE($3, resposta), motivo_retorno=$4, aprovou_destino=$5, resposta_entregue=false, atualizado_em=now()
      WHERE chave=$1 AND destino=$6 AND estado IN (${Object.keys(ORDEM_RETORNO).filter((k) => ORDEM_RETORNO[k] < ORDEM_RETORNO[r.estado]).map((k) => `'${k}'`).join(",")})
      RETURNING id, missao_id, destino_nome`,
    [r.chave, r.estado, r.estado === "respondido" ? String(r.resposta ?? "").slice(0, RESPOSTA_MAX) : null, r.motivo, null, r.pacote]);
  if (!e) return false;
  if (!e.missao_id) return true;
  await registrarEvento(q, Number(e.missao_id), "pedido", { sentido: "mensageiro-retorno", estado: r.estado, destino: r.pacote, destino_nome: e.destino_nome, pedido: Number(e.id), motivo: r.motivo }, "atlas-mcp");
  await entregarAMissao(q, d, r.chave);
  return true;
}

/** Hands what came back to the origin mission, once: a message if it is running; otherwise, for a reply, card 4. */
async function entregarAMissao(q: Q, d: DepsMensageiro, chave: string): Promise<void> {
  const [e] = await q<any>(`UPDATE atlas.mensageiro_enviados SET resposta_entregue=true WHERE chave=$1 AND NOT resposta_entregue AND estado IN ('aberto','negado','expirado','respondido','resposta_negada') RETURNING id, missao_id, destino, destino_nome, estado, resposta, motivo_retorno`, [chave]);
  if (!e?.missao_id) return;
  const missao = Number(e.missao_id), texto = respostaParaAOrigem({ estado: e.estado, pacote: e.destino, pacote_nome: e.destino_nome, resposta: e.resposta, motivo: e.motivo_retorno });
  try {
    if (d.ativa(missao)) { await d.mandarMensagem(missao, texto); return; }
    // The mission has ended: nobody from the destination makes it run again; a person here decides (card 4).
    if (e.estado === "respondido" && await d.podeContinuar(missao)) {
      const [c] = await q<any>(
        `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, comando, classe, categoria, pedido) VALUES ($1,'mensageiro',$2,$3,'local',$4,$5) RETURNING id`,
        [missao, `Continuar a missão ${missao} com a resposta do pacote ${e.destino_nome}?`, texto, CARTAO.continuar, JSON.stringify({ chave, destino: e.destino, destino_nome: e.destino_nome, resposta: e.resposta })]);
      await q(`UPDATE atlas.mensageiro_enviados SET aprovacao_continuar_id=$2 WHERE chave=$1`, [chave, c.id]);
      await registrarEvento(q, missao, "aprovacao", { id: Number(c.id), estado: "pendente", ferramenta: "mensageiro", resumo: `Continuar a missão ${missao} com a resposta do pacote ${e.destino_nome}?` }, "atlas-mcp");
    }
  } catch (err) {
    await q(`UPDATE atlas.mensageiro_enviados SET resposta_entregue=false WHERE chave=$1 AND aprovacao_continuar_id IS NULL`, [chave]);   // try again next round
    throw err;
  }
}

/** Card 4 decided: approved, the mission continues with the reply, under the account of who approved here. */
export async function concluirContinuar(q: Q, d: DepsMensageiro, aprovacao: number): Promise<void> {
  const [a] = await q<any>(`UPDATE atlas.aprovacoes SET pedido = pedido || '{"concluido":true}'::jsonb WHERE id=$1 AND categoria=$2 AND estado='aprovada' AND NOT (pedido ? 'concluido') RETURNING missao_id, comando, conta`, [aprovacao, CARTAO.continuar]);
  if (a) await comConta(a.conta, () => d.mandarMensagem(Number(a.missao_id), a.comando));
}

export async function listarEnviados(q: Q, missao: number) {
  return q<any>(`SELECT id, chave, pai, destino, destino_nome, texto, motivo, estado, resposta, motivo_retorno, aprovou_destino, criado_em, atualizado_em FROM atlas.mensageiro_enviados WHERE missao_id=$1 ORDER BY id`, [missao]);
}

// ---------------------------------------------------------------------------------------------------------------
// Destination (the package that is asked)

/** The request arrives: card 2, without a mission, with the suggested agent. The same key twice is the same card. */
export async function receberPedido(q: Q, d: DepsMensageiro, p: { chave: string; pai: string | null; origem: OrigemMensageiro; aprovou: string; texto: string; motivo: string | null }): Promise<{ id: number; aprovacao: number; novo: boolean }> {
  const [ja] = await q<any>(`SELECT id, aprovacao_id FROM atlas.mensageiro_recebidos WHERE chave=$1`, [p.chave]);
  if (ja) return { id: Number(ja.id), aprovacao: Number(ja.aprovacao_id), novo: false };
  const [ant] = p.pai ? await q<any>(`SELECT texto, resposta_enviada FROM atlas.mensageiro_recebidos WHERE chave=$1 AND origem->>'pacote'=$2`, [p.pai, p.origem.pacote]) : [];
  const anterior = ant ? { texto: ant.texto, resposta: ant.resposta_enviada } : null;
  const sugerido = sugerirAgente(p.texto, d.agentes().filter((a: any) => a.tipo !== "time"));
  const resumo = `Pedido do pacote ${p.origem.pacote_nome} (${p.origem.pacote})${anterior ? ", continuação de um pedido anterior" : ""}`;
  const [a] = await q<any>(
    `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, comando, classe, categoria, pedido) VALUES (NULL,'mensageiro',$1,$2,'local',$3,$4) RETURNING id`,
    [resumo, p.texto, CARTAO.pedido, JSON.stringify({ chave: p.chave, origem: p.origem, aprovou: p.aprovou, texto: p.texto, motivo: p.motivo, agente_sugerido: sugerido, anterior })]);
  try {
    const [r] = await q<any>(
      `INSERT INTO atlas.mensageiro_recebidos (chave, pai, origem, aprovou_origem, texto, motivo, agente_sugerido, aprovacao_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [p.chave, p.pai, JSON.stringify(p.origem), p.aprovou, p.texto, p.motivo, sugerido, a.id]);
    await trilha(q, { conta: `${p.aprovou} (pacote ${p.origem.pacote})`, quem: `pacote ${p.origem.pacote}`, ferramenta: "pedido recebido", resumo: `${resumo}: ${p.texto.slice(0, 200)}`, entrada: { chave: p.chave } });
    return { id: Number(r.id), aprovacao: Number(a.id), novo: true };
  } catch (e: any) {
    // Two deliveries at the same time: the other one won; drop our card.
    await q(`DELETE FROM atlas.aprovacoes WHERE id=$1`, [a.id]);
    if (e?.code !== "23505") throw e;
    const [r] = await q<any>(`SELECT id, aprovacao_id FROM atlas.mensageiro_recebidos WHERE chave=$1`, [p.chave]);
    return { id: Number(r.id), aprovacao: Number(r.aprovacao_id), novo: false };
  }
}

/**
 * What the person sets on a card before deciding: the agent and mode (card 2), or the edited reply (card 3).
 * Returns why it is refused, or null. A reply that looks like it carries a secret is refused.
 */
export async function escolherNoCartao(q: Q, aprovacao: number, e: { agente?: string; modo?: string; texto?: string }, agentes: { id: string }[]): Promise<{ erro?: string; extra?: Record<string, unknown> }> {
  const [a] = await q<any>(`SELECT categoria, estado, pedido FROM atlas.aprovacoes WHERE id=$1`, [aprovacao]);
  if (!a || a.estado !== "pendente") return { erro: "este cartão já foi decidido" };
  if (a.categoria === CARTAO.pedido) {
    if (e.modo !== undefined && !MODOS_DE_PEDIDO.includes(String(e.modo))) return { erro: `modo desconhecido; use ${MODOS_DE_PEDIDO.join(", ")}` };
    if (e.agente !== undefined && !agentes.some((x) => x.id === String(e.agente))) return { erro: "esse agente não existe neste pacote; escolha outro na lista" };
    return { extra: { ...(e.agente ? { agente: String(e.agente) } : {}), ...(e.modo ? { modo: String(e.modo) } : {}) } };
  }
  if (a.categoria === CARTAO.resposta) {
    // Edited or not, what goes back is checked: the agent's own text too.
    const bruto = e.texto ?? a.pedido?.resposta_final ?? a.pedido?.resposta ?? "";
    const texto = String(bruto).replace(/\r\n/g, "\n").trim();
    if (!texto) return { erro: "a resposta está vazia" };
    if (temInvisivel(texto)) return { erro: "a resposta tem caracteres invisíveis, que não apareceriam no cartão; escreva de novo sem eles" };
    if (texto.length > RESPOSTA_MAX) return { erro: `a resposta tem ${texto.length} caracteres e o limite é ${RESPOSTA_MAX}` };
    const s = pareceSegredo(texto);
    if (s) return { erro: `a resposta parece conter um segredo (${s}). Diga onde a credencial está, nunca qual é; o administrador entrega à mão` };
    return { extra: { resposta_final: texto } };
  }
  return { extra: {} };
}

/** Card 2 decided. Approved: one mission, with the marked text, the chosen agent and mode (the agent's ceiling still applies). */
export async function concluirPedido(q: Q, d: DepsMensageiro, aprovacao: number): Promise<void> {
  const [a] = await q<any>(`SELECT estado, conta, observacao, pedido FROM atlas.aprovacoes WHERE id=$1 AND categoria=$2`, [aprovacao, CARTAO.pedido]);
  if (!a || a.estado === "pendente") return;
  const p = a.pedido;
  const estado = a.estado === "aprovada" ? "aberto" : a.estado === "negada" ? "negado" : "expirado";
  // Only one conclusion takes the request; a crash between this and the mission is resumed by retomarMensageiro.
  const [r] = await q<any>(
    `UPDATE atlas.mensageiro_recebidos SET estado=$2, conta_decidiu=$3, motivo_retorno=$4, aviso_pendente=true, aviso_proxima_em=now(), atualizado_em=now()
      WHERE aprovacao_id=$1 AND estado='pendente' RETURNING id, chave, origem`, [aprovacao, estado, a.conta, estado === "negado" ? a.observacao : null]);
  if (!r) return;
  await trilha(q, { conta: a.conta ?? "-", quem: `pacote ${p.origem.pacote}`, ferramenta: "decisão", resumo: `pedido do pacote ${p.origem.pacote}: ${estado}${a.observacao ? ` (${a.observacao})` : ""}`, entrada: { chave: r.chave } });
  if (estado === "aberto") await abrirMissao(q, d, r.chave);
}

async function abrirMissao(q: Q, d: DepsMensageiro, chave: string): Promise<void> {
  const [r] = await q<any>(`SELECT r.*, a.pedido AS cartao FROM atlas.mensageiro_recebidos r JOIN atlas.aprovacoes a ON a.id=r.aprovacao_id WHERE r.chave=$1 AND r.estado='aberto' AND r.missao_id IS NULL`, [chave]);
  if (!r) return;
  const c = r.cartao;
  const v = conferirPedido({ agente: c.agente ?? c.agente_sugerido, modo: c.modo ?? "propoe", pedido: r.texto }, d.agentes());
  if (!v.ok) {
    // The reason stays here (it can name this package's agents); the origin gets a fixed sentence.
    console.error(`mensageiro: o pedido ${chave} não abriu: ${v.erro}`);
    await q(`UPDATE atlas.mensageiro_recebidos SET estado='negado', motivo_retorno=$2, aviso_pendente=true, aviso_proxima_em=now() WHERE chave=$1`, [chave, "o pedido foi aprovado, mas não pôde ser aberto neste pacote"]);
    return;
  }
  const texto = textoMarcado({ texto: v.pedido, motivo: r.motivo, origem: r.origem, aprovou: r.aprovou_origem, anterior: c.anterior });
  let id: number;
  try { id = await comConta(r.conta_decidiu, () => d.criarMissao({ pedido: texto, agente: v.agente, autonomia: v.modo, origem: "mensageiro", pedido_chave: `mensageiro:${chave}` })); }
  catch (e: any) {
    console.error(`mensageiro: o pedido ${chave} não abriu: ${e?.message ?? e}`);
    await q(`UPDATE atlas.mensageiro_recebidos SET estado='negado', motivo_retorno=$2, aviso_pendente=true, aviso_proxima_em=now(), atualizado_em=now() WHERE chave=$1 AND missao_id IS NULL`, [chave, "o pedido foi aprovado, mas não pôde ser aberto neste pacote"]);
    return;
  }
  const [mudou] = await q(`UPDATE atlas.mensageiro_recebidos SET missao_id=$2 WHERE chave=$1 AND missao_id IS NULL RETURNING id`, [chave, id]);
  if (mudou) await comConta(r.conta_decidiu, () => registrarEvento(q, Number(id), "pedido", { sentido: "mensageiro-recebido", origem: r.origem, aprovou: r.aprovou_origem, agente: v.agente, agente_nome: v.agente_nome, modo: v.modo, modo_nome: v.modo_nome }, null));
}

/** atlas_responder_pedido, from the destination mission: the reply written for whoever asked. */
export async function registrarRespostaDoAgente(q: Q, missao: number, texto: string): Promise<boolean> {
  return (await q(`UPDATE atlas.mensageiro_recebidos SET resposta_agente=$2, atualizado_em=now() WHERE missao_id=$1 AND estado='aberto' RETURNING id`, [missao, texto.slice(0, RESPOSTA_MAX)])).length > 0;
}

/** The first time the mission ends: card 3, prefilled with the agent's reply (or the final result, in the same shape). */
export async function aoTerminarMissao(q: Q, missao: number, fim: { resultado: string | null; erro: string | null }): Promise<void> {
  const [r] = await q<any>(`UPDATE atlas.mensageiro_recebidos SET estado='respondendo', atualizado_em=now(), resposta_agente = COALESCE(resposta_agente, $2) WHERE missao_id=$1 AND estado='aberto' RETURNING chave`,
    [missao, respostaDoResultado(fim.resultado, fim.erro)]);
  if (r) await levantarCartaoDeResposta(q, r.chave);
}

/** Card 3 for a request in "respondendo" that has none yet. Safe to call again (a crash between the two writes). */
async function levantarCartaoDeResposta(q: Q, chave: string): Promise<void> {
  const [r] = await q<any>(`SELECT chave, origem, missao_id, resposta_agente FROM atlas.mensageiro_recebidos WHERE chave=$1 AND estado='respondendo' AND aprovacao_resposta_id IS NULL`, [chave]);
  if (!r) return;
  const resumo = `Mandar esta resposta ao pacote ${r.origem.pacote_nome} (${r.origem.pacote})?`;
  const [a] = await q<any>(
    `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, comando, classe, categoria, pedido) VALUES ($1,'mensageiro',$2,$3,'local',$4,$5) RETURNING id`,
    [r.missao_id, resumo, r.resposta_agente, CARTAO.resposta, JSON.stringify({ chave: r.chave, origem: r.origem, resposta: r.resposta_agente })]);
  const [ligou] = await q(`UPDATE atlas.mensageiro_recebidos SET aprovacao_resposta_id=$2 WHERE chave=$1 AND aprovacao_resposta_id IS NULL RETURNING id`, [chave, a.id]);
  if (!ligou) { await q(`DELETE FROM atlas.aprovacoes WHERE id=$1`, [a.id]); return; }   // another round got there first
  if (r.missao_id) await registrarEvento(q, Number(r.missao_id), "aprovacao", { id: Number(a.id), estado: "pendente", ferramenta: "mensageiro", resumo }, null);
}

/** Card 3 decided: released (the edited text, if any), withheld with its reason, or expired. Goes back once. */
export async function concluirResposta(q: Q, aprovacao: number): Promise<void> {
  const [a] = await q<any>(`SELECT estado, conta, observacao, pedido FROM atlas.aprovacoes WHERE id=$1 AND categoria=$2`, [aprovacao, CARTAO.resposta]);
  if (!a || a.estado === "pendente") return;
  const estado = a.estado === "aprovada" ? "respondido" : a.estado === "negada" ? "resposta_negada" : "expirado";
  const [r] = await q<any>(
    `UPDATE atlas.mensageiro_recebidos SET estado=$2, resposta_enviada=$3, motivo_retorno=$4, conta_decidiu=$5, aviso_pendente=true, aviso_proxima_em=now(), atualizado_em=now()
      WHERE aprovacao_resposta_id=$1 AND estado='respondendo' RETURNING chave, origem, resposta_agente`,
    [aprovacao, estado, estado === "respondido" ? (a.pedido.resposta_final ?? a.pedido.resposta) : null, estado === "resposta_negada" ? a.observacao : null, a.conta]);
  if (r) await trilha(q, { conta: a.conta ?? "-", quem: `pacote ${r.origem.pacote}`, ferramenta: "decisão", resumo: `resposta ao pacote ${r.origem.pacote}: ${estado}${a.observacao ? ` (${a.observacao})` : ""}`,
    entrada: { chave: r.chave, resposta_agente: r.resposta_agente, resposta_enviada: estado === "respondido" ? (a.pedido.resposta_final ?? a.pedido.resposta) : null } });
}

export async function paraAvisar(q: Q, limite = 20) {
  return q<any>(`SELECT chave, origem->>'pacote' AS origem, atualizado_em FROM atlas.mensageiro_recebidos WHERE aviso_pendente AND aviso_proxima_em <= now() ORDER BY id LIMIT $1`, [limite]);
}
/** `visto`: the row as it was when sent. A decision that arrived meanwhile keeps the flag, so it goes too. */
export async function marcarAviso(q: Q, chave: string, ok: boolean, visto?: Date | string): Promise<void> {
  if (ok) {
    await q(`UPDATE atlas.mensageiro_recebidos SET aviso_pendente=false, aviso_tentativas=0 WHERE chave=$1 AND ($2::timestamptz IS NULL OR atualizado_em <= $2::timestamptz)`, [chave, visto ?? null]);
    return;
  }
  await q(`UPDATE atlas.mensageiro_recebidos SET aviso_tentativas=aviso_tentativas+1, aviso_proxima_em=now() + $2::interval,
             aviso_pendente = atualizado_em > now() - $3::interval WHERE chave=$1`, [chave, ESPERA, DESISTE]);
}

/** What the entrada takes back to the origin: the state, its reason and, only when released, the reply. */
export async function lerRecebido(q: Q, chave: string) {
  const [r] = await q<any>(`SELECT chave, origem, estado, motivo_retorno, resposta_enviada FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]);
  if (!r) return null;
  const estado = r.estado === "respondendo" ? "aberto" : r.estado === "pendente" ? null : r.estado;
  // State, reason and the released reply: never who decided here.
  return { chave: r.chave, origem: r.origem.pacote as string, estado, motivo: r.motivo_retorno, resposta: r.estado === "respondido" ? r.resposta_enviada : null };
}

/** Destination cards (and card 4 at the origin) expire after 7 days. */
export async function expirarMensageiro(q: Q, d: DepsMensageiro): Promise<void> {
  const l = await q<any>(
    `UPDATE atlas.aprovacoes SET estado='expirada', decidida_em=now(), observacao='sem resposta em 7 dias'
      WHERE estado='pendente' AND categoria IN ($1,$2,$3) AND pedida_em < now() - $4::interval RETURNING id, categoria`, [CARTAO.pedido, CARTAO.resposta, CARTAO.continuar, PRAZO_DESTINO]);
  for (const x of l) {
    if (x.categoria === CARTAO.pedido) await concluirPedido(q, d, Number(x.id));
    if (x.categoria === CARTAO.resposta) await concluirResposta(q, Number(x.id));
  }
}

/** One item failing never holds the others back. */
async function cadaUm<T>(lista: T[], f: (x: T) => Promise<void>): Promise<void> {
  for (const x of lista) { try { await f(x); } catch (e: any) { console.error(`mensageiro: ${e?.message ?? e}`); } }
}

/** At core start, and every few minutes: conclude what was decided while the core was down, and finish what a crash left halfway. */
export async function retomarMensageiro(q: Q, d: DepsMensageiro): Promise<void> {
  await cadaUm(await q<any>(`SELECT r.aprovacao_id FROM atlas.mensageiro_recebidos r JOIN atlas.aprovacoes a ON a.id=r.aprovacao_id WHERE r.estado='pendente' AND a.estado <> 'pendente'`), (x) => concluirPedido(q, d, Number(x.aprovacao_id)));
  await cadaUm(await q<any>(`SELECT chave FROM atlas.mensageiro_recebidos WHERE estado='aberto' AND missao_id IS NULL`), (x) => abrirMissao(q, d, x.chave));
  await cadaUm(await q<any>(`SELECT r.aprovacao_resposta_id FROM atlas.mensageiro_recebidos r JOIN atlas.aprovacoes a ON a.id=r.aprovacao_resposta_id WHERE r.estado='respondendo' AND a.estado <> 'pendente'`), (x) => concluirResposta(q, Number(x.aprovacao_resposta_id)));
  await cadaUm(await q<any>(`SELECT id FROM atlas.aprovacoes WHERE categoria=$1 AND estado='aprovada' AND NOT (pedido ? 'concluido')`, [CARTAO.continuar]), (x) => concluirContinuar(q, d, Number(x.id)));
  await cadaUm(await q<any>(`SELECT chave FROM atlas.mensageiro_recebidos WHERE estado='respondendo' AND aprovacao_resposta_id IS NULL`), (x) => levantarCartaoDeResposta(q, x.chave));
  await cadaUm(await q<any>(`SELECT chave FROM atlas.mensageiro_enviados WHERE NOT resposta_entregue AND estado IN ('aberto','negado','expirado','respondido','resposta_negada')`), (x) => entregarAMissao(q, d, x.chave));
  // A mission that ended without raising card 3 (a crash between the end and the card): raise it now.
  await cadaUm(await q<any>(`SELECT m.id, m.resultado, m.erro FROM atlas.mensageiro_recebidos r JOIN atlas.missoes m ON m.id=r.missao_id WHERE r.estado='aberto' AND m.estado IN ('concluida','falhou','cancelada')`),
    (x) => aoTerminarMissao(q, Number(x.id), { resultado: x.resultado, erro: x.erro }));
}
