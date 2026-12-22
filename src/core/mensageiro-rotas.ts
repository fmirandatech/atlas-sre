/**
 * Internal core routes of the Mensageiro (issue #15). Only the entrada calls them, with the package secret (the
 * server checks it, and the entrada never forwards /interno to a browser). The entrada never trusts a body: it reads
 * each step here, in the core that called it.
 */
import { conferirMotivo, conferirTexto } from "./pedidos.ts";
import { pareceSegredo } from "./segredos.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
const ESTADOS_DE_RETORNO = ["aberto", "negado", "expirado", "respondido", "resposta_negada"];
export interface DepsRotasMensageiro {
  lerIda: (chave: string) => Promise<{ chave: string; pai: string | null; texto: string; motivo: string | null; conta: string; missao: number | null; destino: string } | null>;
  receberPedido: (p: { chave: string; pai: string | null; origem: { pacote: string; pacote_nome: string; missao: number | null }; aprovou: string; texto: string; motivo: string | null }) => Promise<{ novo: boolean }>;
  lerRecebido: (chave: string) => Promise<{ chave: string; origem: string; estado: string | null; motivo: string | null; resposta: string | null } | null>;
  receberRetorno: (r: { chave: string; estado: string; resposta: string | null; motivo: string | null; aprovou: string | null; pacote: string; pacote_nome: string }) => Promise<boolean>;
}
type Resposta = { status: number; corpo: unknown };
const curto = (v: unknown, n: number) => (v === null || v === undefined || v === "" ? null : String(v).slice(0, n));

export async function mensageiroInterno(d: DepsRotasMensageiro, metodo: string, caminho: string, b: any): Promise<Resposta | null> {
  const ida = caminho.match(/^\/interno\/mensageiro\/ida\/([^/]+)$/);
  if (metodo === "GET" && ida) {
    const r = UUID.test(ida[1]) ? await d.lerIda(ida[1]) : null;
    return r ? { status: 200, corpo: r } : { status: 404, corpo: { erro: "esse pedido não existe ou ainda não foi aprovado" } };
  }
  if (metodo === "POST" && caminho === "/interno/mensageiro/receber") {
    const o = b?.origem;
    if (!UUID.test(String(b?.chave ?? "")) || (b?.pai && !UUID.test(String(b.pai))) || !ID.test(String(o?.pacote ?? "")) || !b?.aprovou) return { status: 400, corpo: { erro: "pedido malformado" } };
    // Checked again here: what reaches this package's agent is never trusted to the other side's checks.
    const t = conferirTexto(b.texto);
    if (!t.ok) return { status: 400, corpo: { erro: t.erro } };
    if (pareceSegredo(t.texto)) return { status: 400, corpo: { erro: "o pedido parece conter um segredo" } };
    const cm = conferirMotivo(b.motivo);
    if (!cm.ok) return { status: 400, corpo: { erro: cm.erro } };
    await d.receberPedido({ chave: b.chave, pai: b.pai ?? null, origem: { pacote: o.pacote, pacote_nome: String(o.pacote_nome ?? o.pacote).slice(0, 100), missao: Number(o.missao) || null },
      aprovou: String(b.aprovou).slice(0, 60), texto: t.texto, motivo: cm.texto });
    return { status: 201, corpo: { ok: true } };
  }
  const rec = caminho.match(/^\/interno\/mensageiro\/recebido\/([^/]+)$/);
  if (metodo === "GET" && rec) {
    const r = UUID.test(rec[1]) ? await d.lerRecebido(rec[1]) : null;
    if (!r) return { status: 404, corpo: { erro: "esse pedido não existe neste pacote" } };
    return r.estado ? { status: 200, corpo: r } : { status: 409, corpo: { erro: "ainda não decidido" } };
  }
  if (metodo === "POST" && caminho === "/interno/mensageiro/retorno") {
    if (!UUID.test(String(b?.chave ?? "")) || !ESTADOS_DE_RETORNO.includes(String(b?.estado)) || !ID.test(String(b?.pacote ?? ""))) return { status: 400, corpo: { erro: "retorno malformado" } };
    await d.receberRetorno({ chave: b.chave, estado: b.estado, resposta: b.estado === "respondido" ? String(b.resposta ?? "") : null, motivo: curto(b.motivo, 500), aprovou: null, pacote: b.pacote, pacote_nome: String(b.pacote_nome ?? b.pacote).slice(0, 100) });
    return { status: 200, corpo: { ok: true } };
  }
  return null;
}
