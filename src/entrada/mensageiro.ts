/**
 * The Mensageiro through the entrada (issue #15). Each core says only which request it means (the key); the entrada
 * reads it in that core, checks that the admin opened the path on both sides of the registry, and delivers to the
 * other one. No account check against the destination: who approves there is a person of the destination (decision 3).
 */
import type { PacoteDoRegistro } from "../registro.ts";
import type { ChamarCore } from "./entregas.ts";
import { caminhoAberto } from "../core/mensageiro.ts";

export interface DepsEntradaMensageiro { registro: () => PacoteDoRegistro[]; core: ChamarCore }
type Resposta = { status: number; corpo: unknown };
const recusa = (status: number, erro: string, extra: object = {}): Resposta => ({ status, corpo: { erro, ...extra } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function doOutro(r: { status: number; corpo: any }, quem: string): Resposta | null {
  if (r.status >= 200 && r.status < 300) return null;
  if (r.status >= 400 && r.status < 500) return recusa(r.status, r.corpo?.erro ?? `o pacote ${quem} recusou`);
  if ([0, 502, 503, 504].includes(r.status)) return recusa(502, `o pacote ${quem} não respondeu`, { tentar: true });
  return recusa(502, `o pacote ${quem} falhou ao tratar o pedido`);   // never the internal error: it goes to the other package
}

/** The origin `de` asks to deliver request `chave`. */
export async function enviarMensageiro(d: DepsEntradaMensageiro, de: string, chave: string): Promise<Resposta> {
  if (!UUID.test(chave)) return recusa(400, "diga a chave do pedido");
  const regs = d.registro(), origem = regs.find((p) => p.id === de);
  if (!origem) return recusa(404, "o pacote de origem não está no registro");
  const ida = await d.core(origem, "GET", `/interno/mensageiro/ida/${chave}`, undefined, null);
  const ruimA = doOutro(ida, de); if (ruimA) return ruimA;
  const p = ida.corpo;
  const fechado = caminhoAberto(regs, de, p.destino);
  if (fechado) return recusa(403, fechado);
  const destino = regs.find((x) => x.id === p.destino)!;
  if (!destino.atras_da_entrada) return recusa(409, "o pacote de destino ainda não atende pela entrada do Atlas");
  const r = await d.core(destino, "POST", "/interno/mensageiro/receber", { chave, pai: p.pai, origem: { pacote: de, pacote_nome: origem.nome, missao: p.missao }, aprovou: p.conta, texto: p.texto, motivo: p.motivo }, null);
  return doOutro(r, destino.id) ?? { status: 201, corpo: { ok: true } };
}

/** The destination `de` asks to take back to the origin what was decided on request `chave`. */
export async function avisarMensageiro(d: DepsEntradaMensageiro, de: string, chave: string): Promise<Resposta> {
  if (!UUID.test(chave)) return recusa(400, "diga a chave do pedido");
  const regs = d.registro(), destino = regs.find((p) => p.id === de);
  if (!destino) return recusa(404, "o pacote não está no registro");
  const rec = await d.core(destino, "GET", `/interno/mensageiro/recebido/${chave}`, undefined, null);
  const ruimB = doOutro(rec, de); if (ruimB) return ruimB;
  const x = rec.corpo, origem = regs.find((p) => p.id === x.origem);
  if (!origem) return recusa(404, "o pacote de origem não está mais no registro");
  const r = await d.core(origem, "POST", "/interno/mensageiro/retorno", { chave, estado: x.estado, motivo: x.motivo, resposta: x.resposta, pacote: de, pacote_nome: destino.nome }, null);
  return doOutro(r, origem.id) ?? { status: 200, corpo: { ok: true } };
}
