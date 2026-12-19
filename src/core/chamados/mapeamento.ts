/**
 * Mapeamento de chamados do pacote (bloco `chamados:` do .atlas/pacote.yaml): quais ferramentas do
 * MCP do pacote listam, leem e comentam chamados, e onde fica cada campo na resposta. O núcleo
 * faz a lógica (bola, ordem, travas do comentário); o pacote só declara.
 */
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { parse as parseYaml } from "yaml";

export type CampoChamado = "chave" | "titulo" | "status" | "prioridade" | "projeto" | "time" | "requisitante" | "responsavel" | "criado" | "atualizado" | "rotulos" | "comentarios";
export interface Credencial { arquivo: string; usuario: string; token: string }
export interface Chamada { ferramenta: string; argumentos: Record<string, unknown> }
export interface MapaChamados {
  url: string; prefixos: string[];
  meus: Chamada & { itens: string; proxima?: { resposta: string; argumento: string }; maximo: number; campos: Record<CampoChamado, string>; comentario: { autor: string; em: string; texto: string } };
  eu: Chamada & { nome: string; id: string };
  ler: Chamada & { campos: Record<CampoChamado | "descricao" | "tipo" | "responsavel_id", string> };
  /** Comentar pelo MCP (ferramenta) ou direto pela API (http): o Jira formata mal o Markdown que o MCP recebe. */
  comentar: Partial<Chamada> & { id?: string; http?: { url: string; credencial: Credencial; formato: "adf" | "texto" } };
  /** Encaminhar a outro time (transição com o campo de time, comentário e rótulo), pela api. */
  encaminhar?: { times: string; campo_time: string; transicao: string; entrar: string; rotulo?: string; host_no_titulo?: string };
  /** API do sistema de chamados (escritas que o MCP não faz bem: encaminhar, comentar em ADF). */
  api?: { base: string; credencial: Credencial };
  url_comentario?: string;
  usuarios?: Chamada & { itens: string; nome: string; id: string };
  mencao?: string;
  bola: { status_aguardando?: string; rotulo_encaminhado?: string; time_proprio?: string; automacao?: string };
  pedido: string;
}

/** "a.b.0.c" dentro de um objeto; o que faltar dá undefined. */
export function valorEm(obj: unknown, caminho: string): unknown {
  let o: any = obj;
  for (const k of caminho.split(".")) { if (o === null || o === undefined) return undefined; o = o[k]; }
  return o;
}

/** Troca {nome} nas strings, em objetos e listas. */
export function preencher(modelo: unknown, vars: Record<string, string>): unknown {
  if (typeof modelo === "string") return modelo.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  if (Array.isArray(modelo)) return modelo.map((x) => preencher(x, vars));
  if (modelo && typeof modelo === "object") return Object.fromEntries(Object.entries(modelo).map(([k, v]) => [k, preencher(v, vars)]));
  return modelo;
}

export function jsonDaFerramenta(texto: string): unknown | null {
  try { return JSON.parse(texto); } catch { return null; }
}

const CAMPOS: CampoChamado[] = ["chave", "titulo", "status", "prioridade", "projeto", "time", "requisitante", "responsavel", "criado", "atualizado", "rotulos", "comentarios"];

export function lerMapaChamados(pasta: string): MapaChamados | null {
  const arq = join(pasta, ".atlas", "pacote.yaml");
  if (!existsSync(arq)) return null;
  const c: any = (parseYaml(readFileSync(arq, "utf8")) ?? {}).chamados;
  if (!c) return null;
  const falta = (campo: string) => { throw new Error(`.atlas/pacote.yaml: chamados.${campo} está faltando ou inválido`); };
  const texto = (v: unknown, campo: string) => (typeof v === "string" && v.trim() ? v : falta(campo)) as string;
  const chamada = (x: any, campo: string): Chamada => {
    const f = texto(x?.ferramenta, `${campo}.ferramenta`);
    if (!/^[^/\s]+\/[^/\s]+$/.test(f)) throw new Error(`.atlas/pacote.yaml: chamados.${campo}.ferramenta tem de ser "servidor/ferramenta" (veio "${f}")`);
    return { ferramenta: f, argumentos: x?.argumentos && typeof x.argumentos === "object" ? x.argumentos : {} };
  };
  const campos = (x: any, nomes: string[], campo: string) => Object.fromEntries(nomes.map((n) => [n, texto(x?.[n], `${campo}.${n}`)]));
  for (const k of ["url", "url_comentario"]) if ((k === "url" || c[k] !== undefined) && !/^https?:\/\//.test(texto(c[k], k))) falta(`${k} (precisa começar com http:// ou https://)`);
  const pedido = texto(c.pedido, "pedido");
  const raiz = realpathSync(pasta);
  let real = "";
  try { real = realpathSync(resolve(pasta, pedido)); } catch { real = resolve(pasta, pedido); }
  if (!real.startsWith(raiz + sep) || !real.endsWith(".md")) falta("pedido (um arquivo .md dentro da pasta do pacote)");
  if (!Array.isArray(c.prefixos) || !c.prefixos.length || c.prefixos.some((p: unknown) => !/^[A-Z][A-Z0-9]{1,15}$/.test(String(p)))) falta("prefixos");
  const bola = c.bola ?? {};
  for (const k of ["status_aguardando", "rotulo_encaminhado", "time_proprio", "automacao"]) {
    if (bola[k] === undefined) continue;
    try { new RegExp(String(bola[k]), "i"); } catch { throw new Error(`.atlas/pacote.yaml: chamados.bola.${k} não é um regex válido`); }
  }
  return {
    url: c.url, prefixos: c.prefixos.map(String),
    meus: { ...chamada(c.meus, "meus"), itens: texto(c.meus?.itens, "meus.itens"), maximo: Number(c.meus?.maximo) || 300,
      ...(c.meus?.proxima ? { proxima: { resposta: texto(c.meus.proxima.resposta, "meus.proxima.resposta"), argumento: texto(c.meus.proxima.argumento, "meus.proxima.argumento") } } : {}),
      campos: campos(c.meus?.campos, CAMPOS, "meus.campos") as any, comentario: campos(c.meus?.comentario, ["autor", "em", "texto"], "meus.comentario") as any },
    eu: { ...chamada(c.eu, "eu"), nome: texto(c.eu?.nome, "eu.nome"), id: texto(c.eu?.id, "eu.id") },
    ler: { ...chamada(c.ler, "ler"), campos: campos(c.ler?.campos, [...CAMPOS, "descricao", "tipo", "responsavel_id"], "ler.campos") as any },
    ...(c.api ? { api: { base: destino(c.api.base, c.url, "api.base").replace(/\/+$/, ""), credencial: credencialDe(c.api.credencial, "api") } } : {}),
    ...(c.encaminhar ? { encaminhar: encaminharDe(c.encaminhar, pasta, !!c.api) } : {}),
    comentar: { ...(c.comentar?.http ? { http: comentarHttp(c.comentar.http, c.url, c.api) } : chamada(c.comentar, "comentar")), ...(c.comentar?.id ? { id: String(c.comentar.id) } : {}) },
    ...(c.url_comentario ? { url_comentario: String(c.url_comentario) } : {}),
    ...(c.usuarios ? { usuarios: { ...chamada(c.usuarios, "usuarios"), itens: texto(c.usuarios.itens, "usuarios.itens"), nome: texto(c.usuarios.nome, "usuarios.nome"), id: texto(c.usuarios.id, "usuarios.id") } } : {}),
    ...(c.mencao ? { mencao: String(c.mencao) } : {}),
    bola, pedido,
  };
}

/** Destino de escrita: só https (ou http local) e no MESMO endereço dos chamados (a credencial só vai para lá). */
function destino(url: unknown, urlChamados: string, campo: string): string {
  const erro = (m: string): never => { throw new Error(`.atlas/pacote.yaml: chamados.${campo}: ${m}`); };
  const u = String(url ?? "");
  let alvo: URL, base: URL;
  try { alvo = new URL(u.replace(/\{[a-z_]+\}/g, "x")); base = new URL(urlChamados.replace(/\{[a-z_]+\}/g, "x")); } catch { return erro("url inválida"); }
  const local = ["127.0.0.1", "localhost"].includes(alvo.hostname);
  if (alvo.protocol !== "https:" && !(local && alvo.protocol === "http:")) erro("a url precisa ser https");
  if (alvo.host !== base.host) erro(`a url precisa ficar no mesmo endereço dos chamados (${base.host}): a credencial só vai para lá`);
  return u;
}

/** Credencial num arquivo (fora de ~/.config/atlas), com os NOMES das variáveis. */
export function credencialDe(cr: any, campo: string): Credencial {
  const erro = (m: string): never => { throw new Error(`.atlas/pacote.yaml: ${campo}.credencial: ${m}`); };
  const arquivo = String(cr?.arquivo ?? "").replace(/^~(?=\/)/, process.env.HOME ?? "");
  if (!arquivo.startsWith("/") || /\/\.config\/atlas\//.test(arquivo)) erro("arquivo precisa ser um caminho absoluto fora de ~/.config/atlas");
  for (const k of ["usuario", "token"]) if (!/^[A-Z_][A-Z0-9_]*$/.test(String(cr?.[k] ?? ""))) erro(`${k} precisa ser o NOME da variável no arquivo`);
  return { arquivo, usuario: String(cr.usuario), token: String(cr.token) };
}

/** comentar.http: destino validado; credencial própria ou a da api. */
function comentarHttp(h: any, urlChamados: string, api: any): NonNullable<MapaChamados["comentar"]["http"]> {
  const url = destino(h?.url, urlChamados, "comentar.http.url");
  if (!h?.credencial && !api?.credencial) throw new Error(".atlas/pacote.yaml: chamados.comentar.http: falta a credencial (ou declare chamados.api)");
  const credencial = credencialDe(h?.credencial ?? api.credencial, h?.credencial ? "chamados.comentar.http" : "chamados.api");
  return { url, credencial, formato: h?.formato === "texto" ? "texto" : "adf" };
}

/** Arquivo declarado no mapa: dentro da pasta do pacote (caminho real), com a extensão pedida. */
export function arquivoDoPacote(pasta: string, rel: unknown, ext: RegExp, campo: string): string {
  const raiz = realpathSync(pasta);
  let real = "";
  try { real = realpathSync(resolve(pasta, String(rel ?? ""))); } catch { real = resolve(pasta, String(rel ?? "")); }
  if (!rel || !real.startsWith(raiz + sep) || !ext.test(real)) throw new Error(`.atlas/pacote.yaml: ${campo} precisa ser um arquivo dentro da pasta do pacote`);
  return String(rel);
}

function encaminharDe(e: any, pasta: string, temApi: boolean): NonNullable<MapaChamados["encaminhar"]> {
  const erro = (m: string): never => { throw new Error(`.atlas/pacote.yaml: chamados.encaminhar: ${m}`); };
  if (!temApi) erro("precisa de chamados.api");
  for (const k of ["campo_time", "transicao", "entrar"]) if (typeof e?.[k] !== "string" || !e[k]) erro(`falta ${k}`);
  for (const k of ["transicao", "entrar", "host_no_titulo"]) if (e?.[k] !== undefined) { try { new RegExp(e[k], "i"); } catch { erro(`${k} não é um regex válido`); } }
  if (!/^[a-z0-9_]+$/i.test(e.campo_time)) erro("campo_time inválido");
  return { times: arquivoDoPacote(pasta, e.times, /\.ya?ml$/, "chamados.encaminhar.times"), campo_time: e.campo_time, transicao: e.transicao, entrar: e.entrar,
    ...(e.rotulo ? { rotulo: String(e.rotulo) } : {}), ...(e.host_no_titulo ? { host_no_titulo: String(e.host_no_titulo) } : {}) };
}
