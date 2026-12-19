/**
 * Escolha do tema na Ponte: a ordem de quem decide e a revalidação dos temas do usuário que vêm do
 * servidor (GET /api/temas). Puro: sem navegador, sem rede (quem busca e guarda é temas-carregar.ts).
 *
 * Ordem (desenho do plano 12):
 *  - atrás da entrada única: a preferência da conta, depois o padrão da instalação, depois o tema inicial;
 *  - sem a entrada (acesso direto pela porta): a escolha deste navegador, depois a instalação, depois o inicial.
 * Um id que ninguém conhece (tema apagado, recusado) pula para o próximo da ordem.
 */
import { TEMA_INICIAL, validarTema, type Problema, type Tema } from "../../src/temas/tema.ts";
import { CATALOGO_BASE } from "./vocabulario.ts";

/** Onde o navegador guarda a escolha feita sem a entrada (só o id). */
export const CHAVE_ESCOLHA = "atlas.tema.escolhido";
/** De qual conta é o tema guardado no navegador (atrás da entrada); public/tema-inicial.js também lê. */
export const CHAVE_CONTA = "atlas.tema.conta";
/** Onde o navegador guarda o último tema do usuário aplicado (os dados, para reaplicar sem piscar). */
export const CHAVE_TEMA_USUARIO = "atlas.tema.usuario";

export interface Fontes {
  /** Atrás da entrada única (há conta)? */
  entrada: boolean;
  conta?: string | null;
  navegador?: string | null;
  instalacao?: string | null;
}

/** Qual tema vale, pela ordem; só ids conhecidos (aceitos) contam. Pura. */
export function escolherTema(f: Fontes, conhecidos: Iterable<string>): string {
  const ids = new Set(conhecidos);
  const ordem = [f.entrada ? f.conta : f.navegador, f.instalacao, TEMA_INICIAL];
  for (const id of ordem) if (id && ids.has(id)) return id;
  return TEMA_INICIAL;
}

/**
 * O que fazer quando a lista do servidor (e, atrás da entrada, /entrada/eu) chega. Pura.
 *  - salvo: a escolha salva que passa a valer (da conta, ou deste navegador);
 *  - trocarPara: o tema a aplicar e guardar (null = não troca);
 *  - reaplicar: o tema na tela é do usuário e o arquivo dele mudou: aplicar de novo, com os dados novos.
 * Sem a lista, nada muda. Atrás da entrada, se /entrada/eu falhou (eu === null), não se sabe a
 * escolha da conta: o tema na tela fica (só o arquivo mudado é reaplicado).
 */
export function planoAoAbrir(i: {
  entrada: boolean; listaOk: boolean; eu: { tema?: unknown } | null; navegador: string | null; salvoAntes: string | null;
  instalacao: string | null; conhecidos: Iterable<string>; atual: string | null; mudados: Iterable<string>; aplicar: boolean;
}): { salvo: string | null; trocarPara: string | null; reaplicar: boolean } {
  const euOk = !i.entrada || i.eu !== null;
  const salvo = !i.entrada ? i.navegador : i.eu !== null ? (typeof i.eu.tema === "string" ? i.eu.tema : null) : i.salvoAntes;
  const mudou = !!i.atual && new Set(i.mudados).has(i.atual);
  if (!i.listaOk) return { salvo, trocarPara: null, reaplicar: false };
  if (!euOk || !i.aplicar) return { salvo, trocarPara: null, reaplicar: mudou };
  const id = escolherTema({ entrada: i.entrada, conta: salvo, navegador: salvo, instalacao: i.instalacao }, i.conhecidos);
  return id !== i.atual ? { salvo, trocarPara: id, reaplicar: false } : { salvo, trocarPara: null, reaplicar: mudou };
}

/** Ids de temas do usuário cujos dados mudaram (já conhecidos antes e diferentes agora). Pura. */
export function temasMudados(antes: Map<string, unknown>, depois: Iterable<[string, unknown]>): string[] {
  const out: string[] = [];
  for (const [id, dados] of depois) if (antes.has(id) && JSON.stringify(antes.get(id)) !== JSON.stringify(dados)) out.push(id);
  return out;
}

/** Um item da lista de GET /api/temas, como o servidor manda. */
export interface ItemDoServidor {
  id: string; origem: "embutido" | "usuario"; ok: boolean;
  nome?: string; descricao?: string; autor?: string;
  dados?: unknown; erros?: Problema[]; avisos?: Problema[];
}
export interface RespostaTemas { padrao?: string; padrao_aviso?: string | null; pasta?: string; temas?: ItemDoServidor[] }

export interface Recusado { id: string; erros: Problema[] }
export interface TemasDoServidor { doUsuario: Tema[]; recusados: Recusado[]; avisos: Record<string, Problema[]>; padrao: string | null; padraoAviso: string | null; pasta: string | null }

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const problemas = (v: unknown): Problema[] =>
  (Array.isArray(v) ? v : []).slice(0, 20).map((p: any) => ({ campo: texto(p?.campo, 120) || "arquivo", motivo: texto(p?.motivo, 300) || "recusado" }));

/**
 * Revalida, com o mesmo validador do servidor, cada tema do usuário que veio aceito. Um que não
 * passe aqui (servidor de outra versão, resposta estranha) vira recusado: nada é aplicado sem
 * passar pelo validador da própria Ponte. Pura.
 */
export function revalidarDoServidor(resp: RespostaTemas | null | undefined, embutidos: Record<string, Tema>): TemasDoServidor {
  const out: TemasDoServidor = { doUsuario: [], recusados: [], avisos: {}, padrao: null, padraoAviso: null, pasta: null };
  if (!resp || typeof resp !== "object") return out;
  out.padrao = typeof resp.padrao === "string" ? resp.padrao : null;
  out.padraoAviso = typeof resp.padrao_aviso === "string" ? resp.padrao_aviso.slice(0, 300) : null;
  out.pasta = typeof resp.pasta === "string" ? resp.pasta.slice(0, 300) : null;
  for (const item of Array.isArray(resp.temas) ? resp.temas.slice(0, 300) : []) {
    if (!item || item.origem !== "usuario") continue;
    const id = texto(item.id, 60) || "?";
    if (!item.ok) { out.recusados.push({ id, erros: problemas(item.erros) }); continue; }
    const r = validarTema(item.dados, { idEsperado: id, embutidos, doUsuario: true, chavesVocabulario: Object.keys(CATALOGO_BASE) });
    if (r.ok === false) { out.recusados.push({ id, erros: r.erros }); continue; }
    out.doUsuario.push(r.tema);
    if (r.avisos.length) out.avisos[id] = r.avisos;
  }
  return out;
}

/** Revalida um tema do usuário guardado no navegador ({ id, dados }). Pura. */
export function temaGuardado(bruto: string | null, embutidos: Record<string, Tema>): { tema: Tema; dados: unknown } | null {
  try {
    const g = JSON.parse(bruto ?? "null");
    if (!g || typeof g.id !== "string") return null;
    const r = validarTema(g.dados, { idEsperado: g.id, embutidos, doUsuario: true });
    return r.ok ? { tema: r.tema, dados: g.dados } : null;
  } catch { return null; }
}

/**
 * O motivo de uma recusa em linguagem clara: onde está o problema e o que fazer. Os motivos do
 * validador já são frases; aqui só se diz o lugar do jeito que a pessoa vê no arquivo. Pura.
 */
export function motivoClaro(p: Problema): string {
  if (p.campo === "arquivo") return `O arquivo: ${p.motivo}.`;
  if (p.campo === "pasta") return `A pasta: ${p.motivo}.`;
  return `Em ${p.campo}: ${p.motivo}.`;
}

/** As cores que o cartão do tema mostra de amostra, na ordem. */
export const CORES_DA_AMOSTRA = ["fundo", "painel", "texto", "acento", "missao", "saude", "alerta", "ok"] as const;
