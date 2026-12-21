/**
 * Entrega de um pedido de missão de um pacote a outro. Quem pede manda só o número da aprovação: a entrada lê o
 * cartão no pacote de origem, confere se a conta que aprovou pode ver o destino agora, e entrega o que estava no
 * cartão. O destino não depende do que um agente diz, e a origem só recebe o número e o link da missão.
 * Peça única para todo pedido entre pacotes: o Mensageiro (issue #15) reaproveita daqui.
 */
import { request } from "node:http";
import type { PacoteDoRegistro } from "../registro.ts";
import type { Conta } from "./contas.ts";
import { podeVer } from "./rotear.ts";
import { chaveDoPedido, type OrigemDoPedido, type PedidoDeMissao } from "../core/pedidos.ts";

export interface Resposta { status: number; corpo: unknown }
/** Chama o core de um pacote com o segredo dele. status 0: não respondeu. */
export type ChamarCore = (p: PacoteDoRegistro, metodo: string, caminho: string, corpo: unknown, conta: string | null, extra?: Record<string, string>) => Promise<{ status: number; corpo: any }>;
export interface DepsEntrega {
  registro: () => PacoteDoRegistro[];
  origem: string;
  /** A conta, só se estiver ativa. */
  conta: (nome: string) => Promise<Conta | null>;
  core: ChamarCore;
}

const recusa = (status: number, erro: string, extra: object = {}): Resposta => ({ status, corpo: { erro, ...extra } });
const FORA_DO_AR = "o pacote de destino não respondeu";

export function chamarCore(segredo: (id: string) => string | null, prazoMs = 15_000): ChamarCore {
  return (p, metodo, caminho, corpo, conta, extra = {}) => new Promise((ok) => {
    const s = segredo(p.id);
    if (!s) return ok({ status: 0, corpo: null });
    const r = request({ host: "127.0.0.1", port: p.porta_core, method: metodo, path: caminho, timeout: prazoMs,
      headers: { "content-type": "application/json", host: `127.0.0.1:${p.porta_core}`, "x-atlas-entrada": s, ...(conta ? { "x-atlas-conta": conta } : {}), ...extra } }, (res) => {
      let t = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (t += c));
      res.on("end", () => { try { ok({ status: res.statusCode ?? 0, corpo: t ? JSON.parse(t) : null }); } catch { ok({ status: res.statusCode ?? 0, corpo: null }); } });
      res.on("error", () => ok({ status: 0, corpo: null }));
    });
    r.on("timeout", () => r.destroy(new Error("tempo esgotado")));
    r.on("error", () => ok({ status: 0, corpo: null }));
    r.end(metodo === "GET" ? undefined : JSON.stringify(corpo ?? {}));
  });
}

/** O destino, se a conta existe, está ativa e pode vê-lo. Pacote inexistente e pacote alheio dão a mesma resposta. */
async function acharDestino(d: DepsEntrega, nomeConta: unknown, id: unknown): Promise<{ destino: PacoteDoRegistro } | { recusa: Resposta }> {
  const conta = await d.conta(String(nomeConta ?? ""));
  if (!conta) return { recusa: recusa(403, "esta conta não existe ou está desativada") };
  const destino = d.registro().find((p) => p.id === String(id ?? ""));
  if (!destino || !podeVer(conta, destino.id)) return { recusa: recusa(404, "esse pacote não existe ou a conta não tem acesso a ele") };
  if (!destino.atras_da_entrada) return { recusa: recusa(409, "o pacote de destino ainda não atende pela entrada do Atlas") };
  return { destino };
}

/** A resposta do destino: o que é recusa dele passa adiante; queda vira "tente de novo". */
function doDestino(r: { status: number; corpo: any }): Resposta | null {
  if (r.status >= 200 && r.status < 300 && r.corpo) return null;
  if (r.status >= 400 && r.status < 500) return recusa(r.status, r.corpo?.erro ?? "o pacote de destino recusou o pedido");
  // Só a queda (sem resposta, ou o serviço fora) pede nova tentativa; outro erro do destino é recusa, com o motivo.
  if ([0, 502, 503, 504].includes(r.status)) return recusa(502, FORA_DO_AR, { tentar: true });
  return recusa(502, `o pacote de destino falhou: ${r.corpo?.erro ?? r.status}`);
}

/** Antes do cartão: o destino existe para esta conta, tem o agente, e diz o modo que vai valer. */
export async function conferirEntrega(d: DepsEntrega, b: { conta?: unknown; pacote?: unknown; agente?: unknown; modo?: unknown; pedido?: unknown }): Promise<Resposta> {
  const a = await acharDestino(d, b?.conta, b?.pacote);
  if ("recusa" in a) return a.recusa;
  const r = await d.core(a.destino, "POST", "/interno/pedidos/conferir", { agente: b.agente, modo: b.modo, pedido: b.pedido }, String(b.conta));
  return doDestino(r) ?? { status: 200, corpo: { pacote: a.destino.id, pacote_nome: a.destino.nome, ...r.corpo } };
}

/** Depois do cartão aprovado. Repetir é seguro: a mesma aprovação devolve a mesma missão. */
export async function entregar(d: DepsEntrega, pacoteDeOrigem: string, aprovacao: number): Promise<Resposta> {
  if (!Number.isSafeInteger(aprovacao) || aprovacao < 1) return recusa(400, "diga o número da aprovação");
  const de = d.registro().find((p) => p.id === pacoteDeOrigem);
  if (!de) return recusa(404, "o pacote de origem não está no registro");
  const c = await d.core(de, "GET", `/interno/pedidos/aprovado/${aprovacao}`, undefined, null);
  if (c.status !== 200) return c.status >= 400 && c.status < 500 ? recusa(c.status, c.corpo?.erro ?? "a aprovação não vale") : recusa(502, "o pacote de origem não respondeu", { tentar: true });
  const { conta, missao, pedido } = c.corpo as { conta: string; missao: number | null; pedido: PedidoDeMissao };
  const a = await acharDestino(d, conta, pedido.pacote);
  if ("recusa" in a) return a.recusa;
  const origem: OrigemDoPedido = { tipo: "outro-pacote", pacote: de.id, pacote_nome: de.nome, missao };
  const r = await d.core(a.destino, "POST", "/interno/pedidos", { chave: chaveDoPedido(de.id, pedido.chave ?? aprovacao), aprovacao, origem, agente: pedido.agente, modo: pedido.modo, pedido: pedido.pedido }, conta);
  const ruim = doDestino(r);
  if (ruim) return ruim;
  const id = Number(r.corpo.id);
  return { status: 201, corpo: { id, pacote_nome: a.destino.nome, link: `${d.origem}/${a.destino.id}/#missao-${id}` } };
}
