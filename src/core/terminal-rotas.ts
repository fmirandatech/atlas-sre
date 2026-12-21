/**
 * Rotas internas do core para o programa atlas (a LLM do terminal, com a conta da pessoa). Só a entrada as chama,
 * com o segredo e a conta; a lista do que a chave alcança está em src/entrada/terminal-rotas.ts. Ler é livre; abrir
 * missão ou mandar mensagem vira um cartão neste pacote, que só uma pessoa aprova (src/core/pedidos-banco.ts).
 * Toda chamada entra na trilha do pacote.
 */
import { conferirPedido, conferirTexto } from "./pedidos.ts";

export interface CartaoDoTerminal { tipo: "abrir" | "mensagem"; pacote: string; pacote_nome: string; pedido: string; terminal: string;
  conta: string; agente?: string; agente_nome?: string; modo?: string; modo_nome?: string; missao?: number; missao_titulo?: string }
export interface DepsTerminal {
  pacote: { id: string; nome: string }; origem: string;
  agentes: () => { id: string; nome: string; cargo?: string; descricao?: string; autonomiaMax?: string }[];
  missoes: () => Promise<any[]>;
  missao: (id: number) => Promise<{ id: number; titulo: string; estado: string; autonomia: string; [k: string]: unknown } | null>;
  /** O cartão sem missão não tem evento: o aviso (som e notificação) sai por aqui. */
  avisar?: (a: { resumo: string; terminal: string; conta: string }) => void;
  criarPedido: (p: { tipo: "abrir" | "mensagem"; conta: string; terminal: string; missao: number | null; resumo: string; cartao: CartaoDoTerminal }) => Promise<{ id: number; aprovacao: number }>;
  pedido: (id: number, conta: string) => Promise<{ id: number; tipo: string; estado: string; missao_id: number | null; motivo: string | null } | null>;
  registrarTrilha: (x: { conta: string; terminal: string; ferramenta: string; entrada: unknown; resumo: string; erro: boolean }) => Promise<void>;
}
type Resposta = { status: number; corpo: unknown };

export async function terminalInterno(d: DepsTerminal, metodo: string, caminho: string, b: any, quem: { conta: string; terminal: string }): Promise<Resposta | null> {
  const r = await rota(d, metodo, caminho, b, quem);
  // Consultar o estado de um pedido é o programa esperando a pessoa: não enche a trilha.
  if (r && quem.conta && r.ferramenta !== "pedido") {
    const erro = r.res.status >= 400;
    await d.registrarTrilha({ conta: quem.conta, terminal: quem.terminal, ferramenta: r.ferramenta, entrada: metodo === "POST" ? b : caminho, erro,
      resumo: erro ? String((r.res.corpo as any)?.erro ?? r.res.status) : r.resumo });
  }
  return r?.res ?? null;
}

async function rota(d: DepsTerminal, metodo: string, caminho: string, b: any, quem: { conta: string; terminal: string }):
  Promise<{ ferramenta: string; resumo: string; res: Resposta } | null> {
  const nao = (ferramenta: string, status: number, erro: string) => ({ ferramenta, resumo: erro, res: { status, corpo: { erro } } });
  const link = (n: number) => `${d.origem}/${d.pacote.id}/#missao-${n}`;
  if (!caminho.startsWith("/interno/terminal/")) return null;
  if (!quem.conta) return { ferramenta: "-", resumo: "", res: { status: 403, corpo: { erro: "sem conta" } } };
  if (metodo === "GET" && caminho === "/interno/terminal/agentes") {
    const l = d.agentes().map((a) => ({ id: a.id, nome: a.nome, cargo: a.cargo ?? null, descricao: a.descricao ?? null, modo_maximo: a.autonomiaMax ?? null }));
    return { ferramenta: "agentes", resumo: `${l.length} agentes`, res: { status: 200, corpo: { agentes: l } } };
  }
  if (metodo === "GET" && caminho === "/interno/terminal/missoes") {
    const l = (await d.missoes()).map((m) => ({ ...m, link: link(Number(m.id)) }));
    return { ferramenta: "missoes", resumo: `${l.length} missões`, res: { status: 200, corpo: { missoes: l } } };
  }
  const mm = caminho.match(/^\/interno\/terminal\/missoes\/(\d{1,15})$/);
  if (metodo === "GET" && mm) {
    const m = await d.missao(Number(mm[1]));
    if (!m) return nao("missao", 404, `a missão ${mm[1]} não existe neste pacote`);
    return { ferramenta: "missao", resumo: `missão ${m.id}`, res: { status: 200, corpo: { ...m, link: link(m.id) } } };
  }
  if (metodo === "POST" && caminho === "/interno/terminal/pedidos") {
    const base = { pacote: d.pacote.id, pacote_nome: d.pacote.nome, terminal: quem.terminal, conta: quem.conta };
    let cartao: CartaoDoTerminal, resumo: string, missao: number | null = null;
    if (b?.tipo === "abrir") {
      const c = conferirPedido(b, d.agentes());
      if (!c.ok) return nao("abrir", 400, c.erro);
      // A ordem das chaves é a do cartão: pacote, agente, modo, texto.
      cartao = { tipo: "abrir", pacote: base.pacote, pacote_nome: base.pacote_nome, agente: c.agente, agente_nome: c.agente_nome, modo: c.modo, modo_nome: c.modo_nome, pedido: c.pedido, terminal: quem.terminal, conta: quem.conta };
      resumo = `Abrir uma missão no pacote ${d.pacote.nome} (${d.pacote.id}) para ${c.agente_nome} (@${c.agente})?`;
    } else if (b?.tipo === "mensagem") {
      const m = Number.isSafeInteger(Number(b.missao)) ? await d.missao(Number(b.missao)) : null;
      if (!m) return nao("responder", 404, `a missão ${b.missao} não existe neste pacote`);
      if (m.autonomia === "livre") return nao("responder", 409, 'a missão está no modo "livre": mensagens de fora da tela não chegam a ela');
      const t = conferirTexto(b.pedido);
      if (!t.ok) return nao("responder", 400, t.erro);
      missao = m.id;
      cartao = { tipo: "mensagem", ...base, missao: m.id, missao_titulo: m.titulo, pedido: t.texto };
      resumo = `Mandar esta mensagem à missão ${m.id} (${m.titulo})?`;
    } else return nao("pedido", 400, "tipo de pedido desconhecido: use abrir ou mensagem");
    const p = await d.criarPedido({ tipo: cartao.tipo, conta: quem.conta, terminal: quem.terminal, missao, resumo, cartao });
    if (!missao) d.avisar?.({ resumo, terminal: quem.terminal, conta: quem.conta });
    return { ferramenta: cartao.tipo === "abrir" ? "abrir" : "responder", resumo: `pedido ${p.id}, cartão ${p.aprovacao}`,
      res: { status: 201, corpo: { pedido: p.id, estado: "pendente", aprovar_em: missao ? link(missao) : `${d.origem}/${d.pacote.id}/` } } };
  }
  const mp = caminho.match(/^\/interno\/terminal\/pedidos\/(\d{1,15})$/);
  if (metodo === "GET" && mp) {
    const p = await d.pedido(Number(mp[1]), quem.conta);
    if (!p) return nao("pedido", 404, "esse pedido não existe ou não é da sua conta");
    return { ferramenta: "pedido", resumo: `pedido ${p.id}: ${p.estado}`, res: { status: 200, corpo: { ...p, ...(p.missao_id ? { link: link(p.missao_id) } : {}) } } };
  }
  return null;
}
