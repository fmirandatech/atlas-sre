/**
 * Contexto do mapa estelar para os painéis da Ponte (funções puras, testadas).
 * O nível em que o mapa está (universo, galáxia ou cluster) vira um conjunto de clusters
 * e hosts; cada painel (missões, alertas, comunicações, saúde, transmissão) mostra só o que
 * toca esse conjunto. No universo, tudo passa.
 */
import { galaxias, type ClusterMapa, type Modo } from "./organizar.ts";

export type Nivel = { tipo: "universo" } | { tipo: "galaxia"; galaxia: string } | { tipo: "cluster"; galaxia: string; cluster: string };

export interface ContextoMapa {
  tipo: Nivel["tipo"];
  /** Trilha legível: ["Ambiente PRD", "k8s-prod"]. Vazia no universo. */
  trilha: string[];
  clusters: Set<string>;
  hosts: Set<string>;
}

export const UNIVERSO: ContextoMapa = { tipo: "universo", trilha: [], clusters: new Set(), hosts: new Set() };

export function contextoDoNivel(nivel: Nivel, clusters: ClusterMapa[], modo: Modo): ContextoMapa {
  if (nivel.tipo === "universo") return UNIVERSO;
  const g = galaxias(clusters, modo).find((x) => x.chave === nivel.galaxia);
  if (!g) return UNIVERSO;
  const titulo = g.titulo;
  const escolhidos = nivel.tipo === "cluster" ? g.clusters.filter((c) => c.cluster === nivel.cluster) : g.clusters;
  if (!escolhidos.length) return UNIVERSO;
  return {
    tipo: nivel.tipo,
    trilha: nivel.tipo === "cluster" ? [titulo, nivel.cluster] : [titulo],
    clusters: new Set(escolhidos.map((c) => c.cluster)),
    hosts: new Set(escolhidos.flatMap((c) => (c.hosts ?? []).map((h) => h.hostname.toUpperCase()))),
  };
}

/** O host aparece no texto como palavra inteira (WEB01 não casa com WEB010). Sem convenção de nome fixa. */
const citaHost = (texto: string, h: string) => new RegExp(`(^|[^A-Z0-9_-])${h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Z0-9_-])`).test(texto);

/**
 * Um item está no contexto se o cluster ou o host dele estiverem no conjunto, ou se o texto
 * dele citar um host ou um cluster do conjunto. No universo, sempre está.
 */
export function noContexto(ctx: ContextoMapa, item: { cluster?: string | null; hostname?: string | null; texto?: string | null }): boolean {
  if (ctx.tipo === "universo") return true;
  if (item.cluster && ctx.clusters.has(item.cluster)) return true;
  if (item.hostname && ctx.hosts.has(item.hostname.toUpperCase())) return true;
  const t = item.texto ?? "";
  if (!t) return false;
  const T = t.toUpperCase();
  for (const h of ctx.hosts) if (citaHost(T, h)) return true;
  for (const c of ctx.clusters) if (t.includes(c)) return true;
  return false;
}
