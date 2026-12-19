/**
 * Os chamados em nome do operador, lidos na hora pelo MCP do pacote (porte do legado): paginação,
 * campos pelo mapeamento, bola, último follow-up do Atlas e o extra das frentes (gancho provisório
 * do pacote legado). Cache de 2 minutos.
 */
import { bolaDoChamado, diasDesde, type Bola, type Comentario } from "./bola.ts";
import { jsonDaFerramenta, preencher, valorEm, type MapaChamados } from "./mapeamento.ts";

export interface ChamadoMeu {
  key: string; titulo: string; url: string; projeto: string; status: string; prioridade: string | null;
  time: string | null; requisitante: string | null; criado: string; atualizado: string;
  bola: Bola; dias: number;
  ultimoFollowup: { id: number; estado: string; quando: string; resumo: string | null } | null;
  frente: { proximo_passo: string | null; prioridade: string | null } | null;
}
export interface Followup { id: number; estado: string; quando: string | Date; resultado: string | null }
export interface DepsChamados {
  mapa: MapaChamados;
  chamar: (ref: string, args: unknown, opts?: { exige?: "leitura"; repetir?: boolean }) => Promise<{ texto: string; erro: boolean }>;
  followups: (chaves: string[]) => Promise<Map<string, Followup>>;
  extras?: (chaves: string[]) => Promise<Map<string, { frente?: ChamadoMeu["frente"] }>>;
}

const PESO: Record<string, number> = { highest: 0, alta: 0, high: 1, medium: 2, media: 2, média: 2, low: 3, baixa: 3, lowest: 4 };
const peso = (p: string | null) => PESO[(p ?? "").toLowerCase()] ?? 2;

/** Bola comigo primeiro; depois há mais tempo sem follow-up; depois prioridade; depois mais dias parado. */
export function ordenarChamados(cs: ChamadoMeu[]): ChamadoMeu[] {
  const semFollowup = (c: ChamadoMeu) => (c.ultimoFollowup ? new Date(c.ultimoFollowup.quando).getTime() : 0);
  return [...cs].sort((a, b) =>
    (a.bola.com === "comigo" ? 0 : 1) - (b.bola.com === "comigo" ? 0 : 1)
    || semFollowup(a) - semFollowup(b) || peso(a.prioridade) - peso(b.prioridade) || b.dias - a.dias);
}

/** Data do sistema de chamados em ISO (o MCP pode devolver "2026-12-07 19:57:56 UTC"); ilegível fica como veio. */
export const dataIso = (v: unknown): string => {
  const t = String(v ?? "");
  const d = new Date(t.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC$/, "$1T$2Z"));
  return t && Number.isFinite(d.getTime()) ? d.toISOString() : t;
};
const str = (v: unknown): string | null => (v === undefined || v === null || v === "" ? null : String(v));
const primeiraLinha = (t: string | null) => (t ? t.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#"))?.slice(0, 200) ?? null : null);

/** Quem é o operador no sistema de chamados ({ nome, id }), pelo mapeamento. */
export async function quemSou(d: Pick<DepsChamados, "mapa" | "chamar">): Promise<{ nome: string; id: string }> {
  const r = await d.chamar(d.mapa.eu.ferramenta, d.mapa.eu.argumentos, { exige: "leitura" });
  const j = jsonDaFerramenta(r.texto);
  return { nome: String(valorEm(j, d.mapa.eu.nome) ?? ""), id: String(valorEm(j, d.mapa.eu.id) ?? "") };
}

/** Os comentários de um chamado cru, pelo mapeamento. */
export function comentariosDe(mapa: MapaChamados, cru: unknown, caminho: string): Comentario[] {
  const l = valorEm(cru, caminho);
  return (Array.isArray(l) ? l : []).map((c) => ({
    autor: String(valorEm(c, mapa.meus.comentario.autor) ?? "?"), em: dataIso(valorEm(c, mapa.meus.comentario.em)),
    texto: String(valorEm(c, mapa.meus.comentario.texto) ?? "").trim(),
  }));
}

let cache: { em: number; lista: ChamadoMeu[] } | null = null;

export async function chamadosMeus(d: DepsChamados, forcar = false): Promise<ChamadoMeu[]> {
  if (!forcar && cache && Date.now() - cache.em < 120_000) return cache.lista;
  const { mapa } = d;
  const eu = await quemSou(d).catch(() => ({ nome: "", id: "" }));
  // Sem saber quem é o operador a bola sairia errada em todos: melhor falhar (e não guardar nada em cache).
  if (!eu.nome) throw new Error(`não consegui saber quem é o operador pelo ${mapa.eu.ferramenta}`);
  const crus: unknown[] = [];
  const vistos = new Set<string>();
  let pagina: string | undefined;
  for (let n = 0; n < 50; n++) {
    const args = { ...mapa.meus.argumentos, ...(pagina && mapa.meus.proxima ? { [mapa.meus.proxima.argumento]: pagina } : {}) };
    const r = await d.chamar(mapa.meus.ferramenta, args, { exige: "leitura" });
    const j = jsonDaFerramenta(r.texto);
    const itens = valorEm(j, mapa.meus.itens);
    if (r.erro || !Array.isArray(itens)) { console.error(`chamados: a ferramenta ${mapa.meus.ferramenta} não devolveu a lista em "${mapa.meus.itens}"`); break; }
    crus.push(...itens);
    pagina = mapa.meus.proxima ? str(valorEm(j, mapa.meus.proxima.resposta)) ?? undefined : undefined;
    // Para na página vazia, no token repetido ou no máximo do mapa.
    if (!pagina || !itens.length || vistos.has(pagina) || crus.length >= mapa.meus.maximo) break;
    vistos.add(pagina);
  }
  crus.splice(mapa.meus.maximo);
  const CHAVE = /^[A-Z][A-Z0-9]{1,15}-\d{1,7}$/;
  for (let k = crus.length - 1; k >= 0; k--) if (!CHAVE.test(String(valorEm(crus[k], mapa.meus.campos.chave)))) crus.splice(k, 1);

  const f = mapa.meus.campos;
  const chaves = crus.map((i) => String(valorEm(i, f.chave)));
  const followups = await d.followups(chaves);
  const extras = d.extras ? await d.extras(chaves).catch(() => new Map()) : new Map();
  const lista = crus.map((i): ChamadoMeu => {
    const key = String(valorEm(i, f.chave));
    const comentarios = comentariosDe(mapa, i, f.comentarios);
    const rotulos = valorEm(i, f.rotulos);
    const bola = bolaDoChamado({
      status: String(valorEm(i, f.status) ?? ""), assignee: str(valorEm(i, f.responsavel)), reporter: str(valorEm(i, f.requisitante)),
      labels: Array.isArray(rotulos) ? rotulos.map(String) : [], team: str(valorEm(i, f.time)), updated: dataIso(valorEm(i, f.atualizado)), comentarios,
    }, eu.nome, mapa.bola);
    const fu = followups.get(key);
    return {
      key, titulo: String(valorEm(i, f.titulo) ?? ""), url: String(preencher(mapa.url, { chave: key })),
      projeto: str(valorEm(i, f.projeto)) ?? key.split("-")[0], status: String(valorEm(i, f.status) ?? ""), prioridade: str(valorEm(i, f.prioridade)),
      time: str(valorEm(i, f.time)), requisitante: str(valorEm(i, f.requisitante)), criado: dataIso(valorEm(i, f.criado)), atualizado: dataIso(valorEm(i, f.atualizado)),
      bola, dias: Number.isFinite(diasDesde(bola.desde)) ? diasDesde(bola.desde) : 0,
      ultimoFollowup: fu ? { id: Number(fu.id), estado: fu.estado, quando: new Date(fu.quando).toISOString(), resumo: primeiraLinha(fu.resultado) } : null,
      frente: extras.get(key)?.frente ?? null,
    };
  });
  cache = { em: Date.now(), lista: ordenarChamados(lista) };
  return cache.lista;
}
