/** Mensageiro cards on screen (issue #15): what each card sends when decided, and the thread of requests. Pure. */
import { AUTONOMIAS } from "../../src/core/autonomia.ts";
import { pareceSegredo } from "../../src/core/segredos.ts";

export const ehMensageiro = (a: { categoria?: string | null }) => String(a.categoria ?? "").startsWith("mensageiro-");
/** The modes a person can pick on card 2: never "livre", nor the legacy one. */
export const MODOS_DO_CARTAO = Object.keys(AUTONOMIAS).filter((m) => m !== "livre" && m !== "auto-nao-prod");

export function envioDoCartao(a: { categoria?: string | null }, decisao: "aprovar" | "negar", e: { obs: string; agente?: string; modo?: string; texto?: string }):
  { ok: true; corpo: Record<string, unknown> } | { ok: false; erro: string } {
  const obs = e.obs.trim();
  if (decisao === "negar") return { ok: true, corpo: { decisao, ...(obs ? { observacao: obs } : {}) } };
  // Approving with a note would send nothing of it: only a denial carries a reason (it goes to the other package).
  if (obs && a.categoria !== "mensageiro-continuar") return { ok: false, erro: "Uma ressalva não chegaria a ninguém: para mudar algo, negue com o motivo." };
  if (a.categoria === "mensageiro-pedido") return { ok: true, corpo: { decisao, ...(e.agente ? { agente: e.agente } : {}), ...(e.modo ? { modo: e.modo } : {}) } };
  if (a.categoria === "mensageiro-resposta") {
    const s = e.texto !== undefined ? pareceSegredo(e.texto) : null;
    if (s) return { ok: false, erro: `A resposta parece conter um segredo (${s}). Diga onde a credencial está, nunca qual é.` };
    return { ok: true, corpo: { decisao, ...(e.texto !== undefined ? { texto: e.texto } : {}) } };
  }
  return { ok: true, corpo: { decisao } };
}

/** Requests in thread order: each follow-up right under the one it continues, with its depth. */
export function fioDosPedidos<T extends { id: number; chave: string; pai: string | null }>(l: T[]): (T & { nivel: number })[] {
  const filhos = new Map<string | null, T[]>();
  for (const x of l) { const k = l.some((y) => y.chave === x.pai) ? x.pai : null; filhos.set(k, [...(filhos.get(k) ?? []), x]); }
  const out: (T & { nivel: number })[] = [];
  const andar = (k: string | null, nivel: number) => { for (const x of filhos.get(k) ?? []) { out.push({ ...x, nivel }); andar(x.chave, nivel + 1); } };
  andar(null, 0);
  return out;
}
