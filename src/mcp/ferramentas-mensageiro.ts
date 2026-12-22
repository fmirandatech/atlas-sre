/**
 * Mensageiro tools for mission agents (issue #15). A normal mission may ask another package (card 1 here; the tool
 * does not wait for the reply) and list what it asked. A mission opened by the Mensageiro may only answer: it never
 * asks on its own (decision 2). The reply is written for whoever asked and never carries a secret.
 */
import { randomUUID } from "node:crypto";
import { caminhoAberto, montarResposta, RESPOSTA_MAX } from "../core/mensageiro.ts";
import { conferirMotivo, conferirTexto, temInvisivel } from "../core/pedidos.ts";
import { pareceSegredo } from "../core/segredos.ts";

export interface DepsFerramentasMensageiro {
  pacote: string; missao: number; origemDaMissao: string;
  /** May this mission change things now? Not in read-only missions nor in the plan phase: then it cannot ask either. */
  podeEscrever: () => Promise<boolean>;
  registro: () => { id: string; nome: string; mensageiro?: { manda_para: string[]; recebe_de: string[] } }[];
  confirmar: (resumo: string, pedido: object) => Promise<{ aprovada: boolean; observacao?: string | null; id: number; conta: string | null }>;
  registrarIda: (p: { chave: string; pai: string | null; aprovacao: number; destino: string; destino_nome: string; texto: string; motivo: string | null; conta: string }) => Promise<number>;
  /** The key of an earlier request of this package to the same destination, for a follow-up. */
  chaveAnterior: (id: number, destino: string) => Promise<string | null>;
  listar: () => Promise<any[]>;
  responder: (texto: string) => Promise<boolean>;
}

export function ferramentasDoMensageiro(d: DepsFerramentasMensageiro): Record<string, (a: any) => Promise<string>> {
  if (d.origemDaMissao === "mensageiro") return {
    async atlas_responder_pedido({ feito, precisa_fazer, como_conferir, limites }) {
      const texto = montarResposta({ feito: String(feito ?? ""), precisa_fazer: Array.isArray(precisa_fazer) ? precisa_fazer.map(String) : String(precisa_fazer ?? ""), como_conferir: String(como_conferir ?? ""), limites: String(limites ?? "") });
      if (temInvisivel(texto)) return "Não gravei: a resposta tem caracteres invisíveis, que não apareceriam no cartão.";
      if (texto.length > RESPOSTA_MAX) return `A resposta passou de ${RESPOSTA_MAX} caracteres; resuma.`;
      const s = pareceSegredo(texto);
      if (s) return `Não gravei: a resposta parece conter um segredo (${s}). Diga onde a credencial está, nunca qual é; o administrador entrega à mão.`;
      if (!(await d.responder(texto))) return "Não gravei: este pedido já não está aberto.";
      return "Resposta gravada. Quando a missão terminar, uma pessoa deste pacote confere, pode editar, e só então ela volta a quem pediu. Pode chamar de novo para trocar.";
    },
  };
  return {
    async atlas_pedir_a_pacote({ pacote, pedido, motivo, continua }) {
      if (!(await d.podeEscrever())) return "Não dá: esta missão é só de leitura, ou está na fase de plano. Pedir a outro pacote é uma ação, como as que mudam o ambiente: ponha o pedido no plano, e a pessoa aprova o plano ou muda o modo.";
      const regs = d.registro(), destino = String(pacote ?? "");
      const fechado = caminhoAberto(regs, d.pacote, destino);
      if (fechado) {
        const abertos = regs.find((r) => r.id === d.pacote)?.mensageiro?.manda_para ?? [];
        return `Não dá: ${fechado}. ${abertos.length ? `Este pacote manda pedidos a: ${abertos.join(", ")}.` : "Este pacote ainda não manda pedidos a nenhum outro."}`;
      }
      const t = conferirTexto(pedido);
      if (!t.ok) return `Não dá: ${t.erro}.`;
      const sp = pareceSegredo(t.texto);
      if (sp) return `Não dá: o pedido parece conter um segredo (${sp}). Diga onde a credencial está, nunca qual é.`;
      const cm = conferirMotivo(motivo);
      if (!cm.ok) return `Não dá: ${cm.erro}.`;
      const m = cm.texto;
      let pai: string | null = null;
      if (continua !== undefined && continua !== null) {
        pai = await d.chaveAnterior(Number(continua), destino);
        if (!pai) return `Não dá: o pedido ${continua} não é um pedido desta missão ao pacote ${destino}. Veja atlas_pedidos_a_pacotes.`;
      }
      const nome = regs.find((r) => r.id === destino)!.nome;
      const r = await d.confirmar(`Mandar este pedido ao pacote ${nome} (${destino})?`, { destino, destino_nome: nome, texto: t.texto, motivo: m, continua: continua ?? null });
      if (!r.aprovada) return `A pessoa não confirmou${r.observacao ? `: ${r.observacao}` : ""}. Pergunte o que ela prefere.`;
      const id = await d.registrarIda({ chave: randomUUID(), pai, aprovacao: r.id, destino, destino_nome: nome, texto: t.texto, motivo: m, conta: r.conta ?? "-" });
      return `Pedido ${id} aprovado e na fila de entrega ao pacote ${nome}. Esta ferramenta não espera a resposta: uma pessoa de lá decide se abre o pedido e confere a resposta, que volta a esta missão. Veja o andamento com atlas_pedidos_a_pacotes.`;
    },
    async atlas_pedidos_a_pacotes() {
      const l = await d.listar();
      if (!l.length) return "Esta missão ainda não pediu nada a outro pacote.";
      return l.map((x) => `- pedido ${x.id} ao pacote ${x.destino_nome}${x.pai ? " (continuação)" : ""}: ${x.estado}${x.motivo_retorno ? `. Motivo: ${x.motivo_retorno}` : ""}\n  pedido: ${String(x.texto).slice(0, 200)}${x.resposta ? `\n  resposta: ${String(x.resposta).slice(0, 1500)}` : ""}`).join("\n");
    },
  };
}
