/**
 * A missão como conversa (plano 8): os eventos da transmissão viram mensagens do operador e do agente,
 * uma linha por ferramenta (com o resultado), os pedidos de permissão e os avisos. Pura.
 */
import { textoDoPedido } from "../../src/core/harness.ts";

export interface ItemConversa {
  chave: string; tipo: "operador" | "agente" | "ferramenta" | "permissao" | "subagente" | "aviso";
  em: string; agente?: string | null; texto?: string; anexos?: any[]; ultima?: boolean;
  nome?: string; detalhe?: string; diferenca?: string; resultado?: { resumo: string; erro: boolean };
  aprovacao?: number; estado?: string; resumo?: string; alcance?: string;
}

function detalheDe(nome: string, e: any): { detalhe: string; diferenca?: string } {
  if (nome === "Bash") return { detalhe: String(e?.command ?? "") };
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(nome)) return { detalhe: String(e?.file_path ?? e?.notebook_path ?? ""), diferenca: textoDoPedido(nome, e ?? {}) };
  if (nome === "Read") return { detalhe: String(e?.file_path ?? "") };
  if (nome === "Grep" || nome === "Glob") return { detalhe: String(e?.pattern ?? "") + (e?.path ? ` em ${e.path}` : "") };
  if (nome === "WebFetch" || nome === "WebSearch") return { detalhe: String(e?.url ?? e?.query ?? "") };
  const s = JSON.stringify(e ?? {});
  return { detalhe: s === "{}" ? "" : s.slice(0, 200) };
}

const AVISOS: Record<string, string> = { falhou: "A missão falhou", cancelada: "A missão foi interrompida" };

export function montarConversa(eventos: any[], o: { pedido?: string | null; mostrarPedido: boolean; anexosPedido?: any[] }): ItemConversa[] {
  const out: ItemConversa[] = [];
  if (o.mostrarPedido && o.pedido) out.push({ chave: "pedido", tipo: "operador", em: eventos[0]?.em ?? "", texto: o.pedido, anexos: o.anexosPedido ?? [] });
  const porId = new Map<string, ItemConversa>(), semResultado: ItemConversa[] = [], permissoes = new Map<number, ItemConversa>();
  for (const ev of eventos) {
    const d = ev.dados ?? {}, em = String(ev.em);
    const ult = out[out.length - 1];
    if (ev.tipo === "texto") {
      const t = String(d.texto ?? "").trim();
      if (!t) continue;
      if (ult?.tipo === "agente" && ult.agente === ev.agente) ult.texto += `\n\n${t}`;
      else out.push({ chave: `t${ev.id}`, tipo: "agente", em, agente: ev.agente, texto: t });
    } else if (ev.tipo === "ferramenta") {
      const nome = String(d.nome ?? "?");
      const it: ItemConversa = { chave: `f${ev.id}`, tipo: "ferramenta", em, agente: ev.agente, nome, ...detalheDe(nome, d.entrada) };
      out.push(it);
      if (d.id) porId.set(String(d.id), it);
      semResultado.push(it);
    } else if (ev.tipo === "resultado") {
      const alvo = (d.id && porId.get(String(d.id))) || semResultado.find((x) => !x.resultado && x.agente === ev.agente);
      if (alvo) alvo.resultado = { resumo: String(d.resumo ?? ""), erro: !!d.erro };
    } else if (ev.tipo === "aprovacao") {
      const id = Number(d.id);
      const ja = Number.isFinite(id) ? permissoes.get(id) : undefined;
      if (ja) { ja.estado = String(d.estado ?? ja.estado); if (d.alcance) ja.alcance = String(d.alcance); continue; }
      const it: ItemConversa = { chave: `p${ev.id}`, tipo: "permissao", em, aprovacao: Number.isFinite(id) ? id : undefined, estado: String(d.estado ?? ""), resumo: String(d.resumo ?? ""), nome: String(d.ferramenta ?? ""), ...(d.alcance ? { alcance: String(d.alcance) } : {}) };
      out.push(it);
      if (Number.isFinite(id)) permissoes.set(id, it);
    } else if (ev.tipo === "intervencao") {
      out.push({ chave: `i${ev.id}`, tipo: "operador", em, texto: String(d.texto ?? ""), anexos: d.anexos ?? [] });
    } else if (ev.tipo === "subagente") {
      out.push({ chave: `s${ev.id}`, tipo: "subagente", em, nome: String(d.nome ?? ""), texto: String(d.tarefa ?? d.resumo ?? ""), estado: d.fase });
    } else if (ev.tipo === "estado" && AVISOS[d.para]) {
      out.push({ chave: `e${ev.id}`, tipo: "aviso", em, texto: `${AVISOS[d.para]}${d.motivo ? `: ${d.motivo}` : ""}.` });
    } else if (ev.tipo === "erro") {
      out.push({ chave: `x${ev.id}`, tipo: "aviso", em, texto: String(d.mensagem ?? "erro") });
    }
  }
  for (let i = out.length - 1; i >= 0; i--) if (out[i].tipo === "agente") { out[i].ultima = true; break; }
  return out;
}

/** Teclas modificadoras do Enter, e se o teclado ainda compõe um caractere (acento, IME). */
export interface ModsEnter { shift?: boolean; ctrl?: boolean; meta?: boolean; compondo?: boolean }

/**
 * A tecla manda a mensagem? Com mouse e teclado, Enter envia e Shift+Enter quebra a linha.
 * No toque, Enter quebra a linha (quem envia é o botão "Enviar"); um teclado físico ligado
 * ao tablet ainda envia com Ctrl ou Cmd+Enter. Nunca no meio de uma composição.
 */
export function deveEnviar(tecla: string, mods: ModsEnter, toque: boolean): boolean {
  if (tecla !== "Enter" || mods.compondo) return false;
  if (mods.ctrl || mods.meta) return true;
  if (mods.shift) return false;
  return !toque;
}

/** No meio de uma composição (acento, teclado asiático)? O Safari confirma com um Enter de keyCode 229 e isComposing falso. Pura. */
export function estaCompondo(isComposing: boolean, keyCode: number): boolean {
  return isComposing || keyCode === 229;
}

/** Altura máxima da caixa da conversa: 40% da altura visível (sem o teclado do celular), nunca menos de 96 px. */
export function tetoDaCaixa(alturaVisivel: number): number {
  const h = Number.isFinite(alturaVisivel) ? alturaVisivel : 0;
  return Math.max(96, Math.round(h * 0.4));
}
