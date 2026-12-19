/**
 * Comentário que o operador aprovou (e talvez editou) na tela da missão, postado pelo MCP do pacote.
 * Travas: chave dos prefixos do pacote, 10 a 3000 caracteres, chamado em nome do operador (conferido
 * na hora), um por missão. @Nome vira menção só se a busca achar exatamente uma pessoa.
 */
import { mencoes } from "./bola.ts";
import { quemSou, type DepsChamados } from "./lista.ts";
import { jsonDaFerramenta, preencher, valorEm } from "./mapeamento.ts";

export class ComentarioInvalido extends Error {}
export type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface DepsComentar extends Pick<DepsChamados, "mapa" | "chamar"> {
  q: Q;
  extras?: { aoComentar?: (chave: string, texto: string, url: string) => Promise<void> | void; nota?: (chave: string) => Promise<string | null> };
}

export const chaveValida = (chave: string, prefixos: string[]) => {
  const m = /^([A-Z][A-Z0-9]{1,15})-\d{1,7}$/.exec(chave);
  return !!m && prefixos.includes(m[1]);
};

/** Troca cada @Nome resolvido pela sintaxe de menção do pacote ({id}), só em fronteira de palavra. Pura. */
export function textoComMencoes(texto: string, resolvidas: Map<string, string>, sintaxe: string): string {
  let t = texto;
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [nome, id] of [...resolvidas].sort((a, b) => b[0].length - a[0].length)) {
    t = t.replace(new RegExp(`@${esc(nome)}(?![\\wÀ-ÿ])`, "g"), () => String(preencher(sintaxe, { id })));
  }
  return t;
}

const MAX_MENCOES = 10;

type No = { type: string; text?: string; attrs?: Record<string, unknown>; content?: No[] };
/** Texto → ADF (formato do Jira): um parágrafo por linha; @Nome resolvido vira nó de menção. Pura (porte do legado). */
export function adfDoTexto(texto: string, resolvidas: Map<string, string>): { type: "doc"; version: 1; content: No[] } {
  const nomes = [...resolvidas.keys()].sort((a, b) => b.length - a.length);
  const paragrafo = (linha: string): No => {
    const content: No[] = [];
    let resto = linha;
    while (resto) {
      let melhor: { i: number; nome: string } | null = null;
      for (const n of nomes) {
        const m = new RegExp(`@${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\wÀ-ÿ])`).exec(resto);
        if (m && (!melhor || m.index < melhor.i)) melhor = { i: m.index, nome: n };
      }
      if (!melhor) { content.push({ type: "text", text: resto }); break; }
      if (melhor.i > 0) content.push({ type: "text", text: resto.slice(0, melhor.i) });
      content.push({ type: "mention", attrs: { id: resolvidas.get(melhor.nome), text: `@${melhor.nome}` } });
      resto = resto.slice(melhor.i + melhor.nome.length + 1);
    }
    return { type: "paragraph", content };
  };
  const linhas = texto.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
  return { type: "doc", version: 1, content: linhas.map(paragrafo) };
}

/** Posta pela API declarada no mapa (comentar.http). Sem repetir: falha de rede = resultado incerto. */
async function postarPorHttp(h: NonNullable<DepsComentar["mapa"]["comentar"]["http"]>, chave: string, texto: string, resolvidas: Map<string, string>, corpo: string) {
  const { readEnvFile } = await import("../../config.ts");
  const env = readEnvFile(h.credencial.arquivo);
  const usuario = env[h.credencial.usuario], token = env[h.credencial.token];
  if (!usuario || !token) throw new Error(`a credencial do comentário não está em ${h.credencial.arquivo} (${h.credencial.usuario}, ${h.credencial.token})`);
  let r: Response;
  try {
    r = await fetch(String(preencher(h.url, { chave })), {
      method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { Authorization: "Basic " + Buffer.from(`${usuario}:${token}`).toString("base64"), Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ body: h.formato === "adf" ? adfDoTexto(texto, resolvidas) : corpo }),
    });
  } catch (e: any) {
    throw new Error(`não sei se o comentário foi postado (a conexão caiu no meio: ${String(e?.message ?? e).slice(0, 120)}): confira no chamado antes de tentar de novo`);
  }
  const t = await r.text();
  return { texto: r.ok ? t : `HTTP ${r.status} ${t.slice(0, 200)}`, erro: !r.ok };
}

/**
 * Resolve @Nome só com certeza: igualdade exata (sem caixa) com um único usuário, ou, para nome de 2+
 * palavras, um único usuário cujo nome começa com ele + espaço. A regex pode pegar uma palavra a mais
 * ("@Nome Sobrenome Para"): encurta pelo fim, mas nunca abaixo de 2 palavras. Senão, fica em texto.
 */
async function resolverMencoes(d: DepsComentar, chave: string, texto: string): Promise<{ resolvidas: Map<string, string>; nao: string[] }> {
  const resolvidas = new Map<string, string>();
  const nao: string[] = [];
  const u = d.mapa.usuarios;
  const nomes = mencoes(texto);
  for (const nome of nomes.slice(0, MAX_MENCOES)) {
    let achou = false;
    if (u && (d.mapa.mencao || d.mapa.comentar.http?.formato === "adf")) {
      const partes = nome.split(" ");
      const minimo = Math.min(2, partes.length);
      for (let n = partes.length; n >= minimo && !achou; n--) {
        const tentativa = partes.slice(0, n).join(" ");
        const r = await d.chamar(u.ferramenta, preencher(u.argumentos, { nome: tentativa, chave }), { exige: "leitura" });
        const lista = valorEm(jsonDaFerramenta(r.texto), u.itens);
        const us = (Array.isArray(lista) ? lista : []).map((x) => ({ nome: String(valorEm(x, u.nome) ?? ""), id: valorEm(x, u.id) }))
          .filter((x) => typeof x.id === "string" && x.id);
        const alvo = tentativa.toLowerCase();
        const iguais = us.filter((x) => x.nome.toLowerCase() === alvo);
        const candidatos = iguais.length ? iguais : n >= 2 ? us.filter((x) => x.nome.toLowerCase().startsWith(alvo + " ")) : [];
        if (candidatos.length === 1) { resolvidas.set(tentativa, String(candidatos[0].id)); achou = true; }
        else if (candidatos.length > 1) break;   // ambíguo: nunca menciona a pessoa errada
      }
    }
    if (!achou) nao.push(nome);
  }
  nao.push(...nomes.slice(MAX_MENCOES));
  return { resolvidas, nao };
}

export async function postarComentario(d: DepsComentar, chave: string, texto: string, missaoId: number | null) {
  if (!chaveValida(chave, d.mapa.prefixos)) throw new ComentarioInvalido(`chave inválida (o pacote aceita ${d.mapa.prefixos.join(", ")})`);
  const t = String(texto ?? "").trim();
  if (t.length < 10 || t.length > 3000) throw new ComentarioInvalido("o comentário precisa ter de 10 a 3000 caracteres");
  const lido = await d.chamar(d.mapa.ler.ferramenta, preencher(d.mapa.ler.argumentos, { chave }), { exige: "leitura" });
  const cru = jsonDaFerramenta(lido.texto);
  if (lido.erro || !cru) throw new ComentarioInvalido(`não consegui ler o ${chave}; nada foi postado`);
  const eu = await quemSou(d);
  const donoCru = valorEm(cru, d.mapa.ler.campos.responsavel_id);
  const dono = typeof donoCru === "string" || typeof donoCru === "number" ? String(donoCru) : "";
  if (!eu.id || !dono || dono !== eu.id) {
    throw new ComentarioInvalido(`o ${chave} não está em seu nome (responsável: ${String(valorEm(cru, d.mapa.ler.campos.responsavel) ?? "ninguém")}); nada foi postado`);
  }
  if (missaoId) {
    const [ja] = await d.q(`SELECT criado_em FROM atlas.comentarios_postados WHERE missao_id=$1`, [missaoId]);
    if (ja) throw new ComentarioInvalido(`o comentário desta missão já foi postado ${new Date(ja.criado_em).toLocaleString("pt-BR")}`);
  }
  const { resolvidas, nao } = await resolverMencoes(d, chave, t);
  const corpo = d.mapa.mencao && !d.mapa.comentar.http ? textoComMencoes(t, resolvidas, d.mapa.mencao) : t;
  // Reserva antes de postar: dois cliques (ou duas abas) na mesma missão postam uma vez só.
  let reserva: any = null;
  if (missaoId) {
    [reserva] = await d.q(
      `INSERT INTO atlas.comentarios_postados (chave, missao_id, texto) VALUES ($1,$2,$3)
       ON CONFLICT (missao_id) WHERE missao_id IS NOT NULL DO NOTHING RETURNING id, criado_em`, [chave, missaoId, t]);
    if (!reserva) throw new ComentarioInvalido("o comentário desta missão já foi postado (ou está sendo postado agora)");
  }
  let r: { texto: string; erro: boolean };
  try {
    const h = d.mapa.comentar.http;
    r = h ? await postarPorHttp(h, chave, t, resolvidas, corpo)
      : await d.chamar(d.mapa.comentar.ferramenta!, preencher(d.mapa.comentar.argumentos, { chave, texto: corpo }), { repetir: false });
  }
  catch (e: any) {
    // Resultado incerto: a reserva fica (não posta de novo sozinho); o operador confere no chamado.
    throw new Error(String(e?.message ?? e));
  }
  if (r.erro) {
    if (reserva) await d.q(`DELETE FROM atlas.comentarios_postados WHERE id=$1`, [reserva.id]);
    throw new Error(`o sistema de chamados recusou o comentário: ${r.texto.slice(0, 300)}`);
  }
  const id = d.mapa.comentar.id ? String(valorEm(jsonDaFerramenta(r.texto), d.mapa.comentar.id) ?? "") : "";
  const [linha] = reserva
    ? await d.q(`UPDATE atlas.comentarios_postados SET comentario_id=$2, mencoes=$3 WHERE id=$1 RETURNING id, criado_em`, [reserva.id, id || null, Object.fromEntries(resolvidas)])
    : await d.q(`INSERT INTO atlas.comentarios_postados (chave, missao_id, texto, comentario_id, mencoes) VALUES ($1,$2,$3,$4,$5) RETURNING id, criado_em`,
      [chave, null, t, id || null, Object.fromEntries(resolvidas)]);
  const url = urlDoComentario(d.mapa, chave, id);
  await Promise.resolve(d.extras?.aoComentar?.(chave, t, url)).catch(() => {});
  return { ok: true, comentario_id: id, postado_em: linha?.criado_em ?? reserva?.criado_em, url, mencionados: [...resolvidas.keys()], nao_resolvidos: nao };
}

export const urlDoComentario = (mapa: DepsComentar["mapa"], chave: string, id: string | null) =>
  String(id && mapa.url_comentario ? preencher(mapa.url_comentario, { chave, id }) : preencher(mapa.url, { chave }));

export async function postadoDaMissao(d: Pick<DepsComentar, "q" | "mapa">, missaoId: number) {
  const [r] = await d.q(`SELECT chave, texto, comentario_id, criado_em, mencoes FROM atlas.comentarios_postados WHERE missao_id=$1`, [missaoId]);
  return r ? { ...r, url: urlDoComentario(d.mapa, r.chave, r.comentario_id) } : null;
}
