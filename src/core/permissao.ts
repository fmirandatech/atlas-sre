/**
 * Pedido de permissão do harness respondido pela Ponte (plano 6A). O que o Claude Code perguntaria no
 * terminal vira um cartão em "Aguardando você"; a missão espera a decisão (até 30 min) e segue.
 */
import type { PedidoPermissao, RespostaPermissao } from "./motor.ts";
import { textoDoPedido } from "./harness.ts";
import { comConta } from "./conta-atual.ts";

type Q = <T = any>(sql: string, params?: any[]) => Promise<T[]>;
/** Sem prazo: como o Claude Code no terminal, o pedido espera o operador (ou a missão ser interrompida). */
export const PRAZO_MS = Infinity;

export function respostaDaAprovacao(a: { estado: string; sempre?: boolean | null; observacao?: string | null }): RespostaPermissao {
  if (a.estado === "aprovada") return { decisao: a.sempre ? "sempre" : "uma-vez" };
  if (a.estado === "negada") return { decisao: "negar", ...(a.observacao ? { motivo: a.observacao } : {}) };
  return { decisao: "negar", motivo: "ninguém respondeu a tempo", expirou: true };
}

/** O harness manda esta frase quando não há motivo a dar: no cartão, só repetiria o título, em inglês. */
const MOTIVO_VAZIO = /^this command requires approval\.?$/i;

/** O título do cartão: o texto do harness; sem ele, uma frase a partir do pedido. Pura. */
export function resumoDoPedido(p: Pick<PedidoPermissao, "nome" | "entrada" | "titulo" | "motivo">): string {
  const e = p.entrada ?? {};
  const base = p.titulo
    ?? (p.nome === "Bash" ? `quer rodar um comando${e.description ? `: ${e.description}` : ""}`
      : /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(p.nome) ? `quer editar ${e.file_path ?? e.notebook_path ?? "um arquivo"}`
      : p.nome === "Read" ? `quer ler ${e.file_path ?? "um arquivo"}`
      : p.nome === "WebFetch" ? `quer abrir ${e.url ?? "uma página"}`
      : `quer usar ${p.nome}`);
  return (base.slice(0, 500) + (p.motivo && !MOTIVO_VAZIO.test(p.motivo.trim()) ? ` (${p.motivo.slice(0, 300)})` : ""));
}

export async function esperarDecisao(q: Q, id: number, o: { prazoMs?: number; intervaloMs?: number; sinal?: AbortSignal } = {}): Promise<RespostaPermissao> {
  const fim = Date.now() + (o.prazoMs ?? PRAZO_MS);
  while (true) {
    if (o.sinal?.aborted) {
      await q(`UPDATE atlas.aprovacoes SET estado='expirada', decidida_em=now(), observacao='missão interrompida' WHERE id=$1 AND estado='pendente'`, [id]);
      return { decisao: "negar", motivo: "a missão foi interrompida", expirou: true };
    }
    const [a] = await q<any>(`SELECT estado, sempre, observacao FROM atlas.aprovacoes WHERE id=$1`, [id]);
    if (a && a.estado !== "pendente") return respostaDaAprovacao(a);
    if (Date.now() >= fim) {
      await q(`UPDATE atlas.aprovacoes SET estado='expirada', decidida_em=now() WHERE id=$1 AND estado='pendente'`, [id]);
      return respostaDaAprovacao({ estado: "expirada" });
    }
    await new Promise((r) => setTimeout(r, o.intervaloMs ?? 1000));
  }
}

/** Grava o cartão, anuncia na transmissão e espera. */
export async function pedirPermissaoAoOperador(q: Q, missaoId: number, agente: string, p: PedidoPermissao,
  evento: (tipo: "aprovacao", dados: Record<string, unknown>, agente: string) => Promise<void>): Promise<RespostaPermissao> {
  const resumo = resumoDoPedido(p);
  const [a] = await q<any>(
    `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, comando, host, classe, categoria, sugestoes)
     VALUES ($1,$2,$3,$4,$5,'local','harness',$6) RETURNING id`,
    [missaoId, p.nome, resumo, textoDoPedido(p.nome, p.entrada), p.caminhoBloqueado, JSON.stringify(p.sugestoes ?? [])]);
  await evento("aprovacao", { id: Number(a.id), estado: "pendente", ferramenta: p.nome, resumo }, agente);
  const r = await esperarDecisao(q, Number(a.id), { sinal: p.sinal });
  // Expirou ou a missão parou: não foi o operador quem negou.
  const estado = r.expirou ? "expirada" : r.decisao === "negar" ? "negada" : r.decisao === "sempre" ? "aprovada-sempre" : "aprovada";
  // A missão roda sem conta (a fila não herda quem pediu): quem respondeu está no cartão.
  const [decidida] = await q<any>(`SELECT conta FROM atlas.aprovacoes WHERE id=$1`, [Number(a.id)]);
  await comConta(decidida?.conta ?? null, () =>
    evento("aprovacao", { id: Number(a.id), estado, ferramenta: p.nome, resumo, observacao: r.motivo ?? null, ...(r.decisao === "sempre" && p.sugestoes?.every((s) => s.destination === "session") ? { alcance: "missao" } : {}) }, r.expirou ? "atlas" : "operador"));
  return r;
}
