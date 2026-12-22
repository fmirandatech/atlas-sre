/**
 * Trilha (plano 6B): tudo o que o agente fez numa missão, legível e exportável. Derivada dos eventos da
 * transmissão: comando e resultado, edição com a diferença, leitura, busca, web, ferramentas MCP,
 * pedido de permissão e quem respondeu, mensagem do operador. Pura.
 */
import { textoDoPedido } from "./harness.ts";

export type TipoTrilha = "terminal" | "mensageiro" | "comando" | "edicao" | "leitura" | "busca" | "web" | "ferramenta" | "permissao" | "operador" | "subagente" | "pedido";
export interface ItemTrilha {
  id: number; em: string; missao_id: number; agente: string | null; conta: string | null;
  tipo: TipoTrilha; ferramenta: string; detalhe: string; diferenca?: string;
  resultado?: { resumo: string; erro: boolean };
}

function classificar(nome: string, e: any): { tipo: TipoTrilha; detalhe: string; diferenca?: string } {
  if (nome === "Bash") return { tipo: "comando", detalhe: String(e?.command ?? "") };
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(nome)) return { tipo: "edicao", detalhe: String(e?.file_path ?? e?.notebook_path ?? ""), diferenca: textoDoPedido(nome, e ?? {}) };
  if (nome === "Read") return { tipo: "leitura", detalhe: String(e?.file_path ?? "") };
  if (nome === "Grep" || nome === "Glob") return { tipo: "busca", detalhe: String(e?.pattern ?? "") + (e?.path ? ` em ${e.path}` : "") };
  if (nome === "WebFetch" || nome === "WebSearch") return { tipo: "web", detalhe: String(e?.url ?? e?.query ?? "") };
  return { tipo: "ferramenta", detalhe: JSON.stringify(e ?? {}).slice(0, 300) };
}

/** As frases do pedido entre pacotes. Na tela, vêm do vocabulário (mesmas chaves, em ui/src/vocabulario.ts). */
export const FRASES_PEDIDO: Record<string, string> = {
  "mensageiro.estado.aberto": "aberto lá", "mensageiro.estado.negado": "não aberto", "mensageiro.estado.expirado": "venceu sem resposta",
  "mensageiro.estado.respondido": "respondido", "mensageiro.estado.resposta-negada": "resposta não liberada", "mensageiro.estado.nao-entregue": "não entregue",
  "mensageiro.estado.enviado": "esperando uma pessoa de lá", "mensageiro.estado.aprovado": "na fila de entrega",
  "trilha.mensageiro.enviado": "pediu ao pacote {destino_nome}: pedido {pedido}",
  "trilha.mensageiro.entregue": "o pedido {pedido} chegou ao pacote {destino_nome}",
  "trilha.mensageiro.retorno": "o pacote {destino_nome} respondeu ao pedido {pedido}: {estado}",
  "trilha.mensageiro.recebido": "aberta a pedido do pacote {origem_nome} ({origem_pacote}){origem_missao}, aprovado lá por {aprovou}, para {agente_nome} (@{agente}), no modo: {modo}",
  "trilha.pedido.enviado": "abriu a missão {missao} no pacote {pacote_nome} ({pacote}), para {agente_nome} (@{agente}), no modo: {modo}; aprovação {aprovacao}",
  "trilha.pedido.recebido": "aberta a pedido do pacote {origem_nome} ({origem_pacote}){origem_missao}, para {agente_nome} (@{agente}), no modo: {modo}; aprovação {aprovacao}",
  "trilha.pedido.terminal": "aberta a pedido do terminal {terminal} (conta {conta}), para {agente_nome} (@{agente}), no modo: {modo}; aprovação {aprovacao}",
};
type Frase = (chave: string, v: Record<string, unknown>) => string;
const fraseDaTrilha: Frase = (chave, v) => FRASES_PEDIDO[chave].replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

/** O pedido de missão entre pacotes numa frase: na origem, o que foi aberto; no destino, de onde veio. */
export function textoEntrePacotes(d: any, frase: Frase = fraseDaTrilha): string {
  const o = d.origem ?? {};
  const v = { missao: d.missao, pacote: d.pacote, pacote_nome: d.pacote_nome ?? d.pacote, agente: d.agente, agente_nome: d.agente_nome ?? d.agente, modo: d.modo_nome ?? d.modo,
    aprovacao: d.aprovacao, origem_pacote: o.pacote, origem_nome: o.pacote_nome ?? o.pacote, origem_missao: o.missao ? `, missão ${o.missao}` : "", terminal: o.terminal, conta: o.conta,
    destino_nome: d.destino_nome, pedido: d.pedido, aprovou: d.aprovou,
    estado: d.estado ? frase(`mensageiro.estado.${String(d.estado).replace(/_/g, "-")}`, {}) : "" };
  if (String(d.sentido).startsWith("mensageiro-")) return frase(`trilha.${String(d.sentido).replace("-", ".")}`, v);
  if (d.sentido === "enviado") return frase("trilha.pedido.enviado", v);
  return frase(o.tipo === "terminal" ? "trilha.pedido.terminal" : "trilha.pedido.recebido", v);
}

/** Uma chamada do programa atlas a este pacote (atlas.trilha_terminal), como linha da trilha. Pura. */
export function itemDoTerminal(r: { id: number | string; em: Date | string; conta: string; terminal: string; ferramenta: string; resumo: string; erro: boolean; tipo?: string; entrada?: any }): ItemTrilha {
  // A Mensageiro reply decision keeps the agent's text and the one sent (or withheld).
  const e = r.entrada, textos = e && (e.resposta_agente || e.resposta_enviada)
    ? { resultado: { resumo: `Texto do agente:\n${e.resposta_agente ?? "-"}\n\nTexto enviado:\n${e.resposta_enviada ?? "(não enviado)"}`, erro: false } } : {};
  return { ...textos, id: -Number(r.id), em: r.em instanceof Date ? r.em.toISOString() : String(r.em), missao_id: null as any, agente: r.terminal, conta: r.conta,
    tipo: r.tipo === "mensageiro" ? "mensageiro" : "terminal", ferramenta: r.ferramenta, detalhe: `${r.ferramenta}: ${r.resumo}`, ...(r.erro ? { resultado: { resumo: r.resumo, erro: true } } : {}) };
}

export function montarTrilha(eventos: any[]): ItemTrilha[] {
  const out: ItemTrilha[] = [];
  const porId = new Map<string, ItemTrilha>();
  const semResultado = new Map<string, ItemTrilha[]>();   // por agente, para eventos antigos sem id
  const aprovacoes = new Map<string, ItemTrilha>();
  for (const ev of eventos) {
    const d = ev.dados ?? {};
    const base = { id: Number(ev.id), em: ev.em instanceof Date ? ev.em.toISOString() : String(ev.em), missao_id: Number(ev.missao_id), agente: ev.agente ?? null, conta: ev.conta ?? null };
    if (ev.tipo === "ferramenta") {
      const item: ItemTrilha = { ...base, ferramenta: String(d.nome ?? "?"), ...classificar(String(d.nome ?? ""), d.entrada) };
      out.push(item);
      if (d.id) porId.set(String(d.id), item);
      const fila = semResultado.get(base.agente ?? "") ?? [];
      fila.push(item); semResultado.set(base.agente ?? "", fila);
    } else if (ev.tipo === "resultado") {
      const r = { resumo: String(d.resumo ?? ""), erro: !!d.erro };
      let alvo = d.id ? porId.get(String(d.id)) : undefined;
      const fila = semResultado.get(base.agente ?? "") ?? [];
      if (!alvo) alvo = fila.find((x) => !x.resultado);
      if (alvo) { alvo.resultado = r; const i = fila.indexOf(alvo); if (i >= 0) fila.splice(i, 1); }
    } else if (ev.tipo === "aprovacao") {
      // Pedido e decisão do mesmo cartão (mesmo id) viram uma linha só, com o estado final e quem respondeu.
      const detalhe = `${d.estado ?? "?"}: ${d.resumo ?? ""}${d.observacao ? ` (${d.observacao})` : ""}`.slice(0, 600);
      const ja = d.id !== undefined ? aprovacoes.get(String(d.id)) : undefined;
      if (ja) { ja.detalhe = detalhe; if (base.conta) ja.conta = base.conta; continue; }
      const item: ItemTrilha = { ...base, tipo: "permissao", ferramenta: String(d.ferramenta ?? ""), detalhe };
      out.push(item);
      if (d.id !== undefined) aprovacoes.set(String(d.id), item);
    } else if (ev.tipo === "intervencao") {
      out.push({ ...base, tipo: "operador", ferramenta: "", detalhe: String(d.texto ?? "").slice(0, 2000) });
    } else if (ev.tipo === "pedido") {
      out.push({ ...base, tipo: "pedido", ferramenta: "", detalhe: textoEntrePacotes(d) });
    } else if (ev.tipo === "subagente") {
      out.push({ ...base, tipo: "subagente", ferramenta: String(d.nome ?? ""), detalhe: `${d.fase === "inicio" ? "começou" : "terminou"}: ${d.tarefa ?? d.resumo ?? ""}`.slice(0, 600) });
    }
  }
  return out;
}

const celula = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function paraCsv(itens: ItemTrilha[]): string {
  const cab = ["em", "missao", "agente", "conta", "tipo", "ferramenta", "detalhe", "resultado", "erro"];
  const linhas = itens.map((i) => [i.em, i.missao_id, i.agente, i.conta, i.tipo, i.ferramenta, i.detalhe, i.resultado?.resumo ?? "", i.resultado ? (i.resultado.erro ? "sim" : "nao") : "nao"].map(celula).join(","));
  return [cab.join(","), ...linhas].join("\r\n");
}
