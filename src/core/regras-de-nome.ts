/**
 * Regras de nome de cluster: como o Atlas lê tecnologia e ambiente pelo nome de um cluster, encurta
 * o nome no mapa e casa o nome do inventário com o do Grafana. O núcleo só conhece nomes genéricos
 * de tecnologia de mercado e os sufixos comuns de ambiente; a convenção de cada ambiente vem do
 * pacote, no bloco declarativo "nomes:" do .atlas/pacote.yaml (docs/PACOTES.md), e chega à
 * interface pelo /sobre. O pacote só acrescenta à lista neutra: nunca tira. Sem bloco, um nome
 * que não casa com nada fica no grupo "outros" e aparece inteiro. Puro (servidor e interface).
 */

export const IDS_TECNOLOGIA = ["k8s", "swarm", "dados"] as const;
export const IDS_AMBIENTE = ["prod", "staging", "dev"] as const;
export type IdTecnologia = (typeof IDS_TECNOLOGIA)[number];
export type IdAmbiente = (typeof IDS_AMBIENTE)[number];

export interface RegrasDeNome {
  /** Prefixos do nome do cluster que indicam a tecnologia (o primeiro que casar vale). */
  tecnologias: Record<IdTecnologia, string[]>;
  /** Partes do nome (separadas por - ou _) que indicam o ambiente. */
  ambientes: Record<IdAmbiente, string[]>;
  /** Prefixos tirados do nome curto do cluster no mapa. */
  ocultar: string[];
  /** Prefixos ignorados ao casar o nome do inventário com o do Grafana. */
  compararSem: string[];
}

/** O que o núcleo reconhece sozinho: só nomes de mercado e sufixos comuns. */
export const REGRAS_NEUTRAS: RegrasDeNome = {
  tecnologias: {
    k8s: ["k8s-", "kubernetes-", "eks-", "aks-", "gke-"],
    swarm: ["swarm-"],
    dados: ["rabbitmq", "redis", "kafka", "postgres", "mysql", "mongodb"],
  },
  ambientes: { prod: ["prod", "production"], staging: ["staging", "stg"], dev: ["dev"] },
  ocultar: ["k8s-", "kubernetes-", "eks-", "aks-", "gke-"],
  compararSem: [],
};

const PARTE = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
const LIMITE = 20;

/** Uma lista de partes de nome vinda do pacote: só texto curto em minúsculas, sem repetir. */
function lista(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map((x) => String(x ?? "").trim().toLowerCase()).filter((x) => PARTE.test(x)))].slice(0, LIMITE);
}

/**
 * O bloco "nomes:" do pacote somado às regras neutras. Chave desconhecida, valor que não é lista
 * ou parte com caractere estranho são ignorados (nunca lança: regra ruim não derruba a tela).
 */
export function regrasDoPacote(bruto: unknown): RegrasDeNome {
  const b = bruto && typeof bruto === "object" ? (bruto as Record<string, any>) : {};
  const t = b.tecnologias && typeof b.tecnologias === "object" ? b.tecnologias : {};
  const a = b.ambientes && typeof b.ambientes === "object" ? b.ambientes : {};
  const somar = (base: string[], mais: unknown) => [...new Set([...base, ...lista(mais)])];
  return {
    tecnologias: Object.fromEntries(IDS_TECNOLOGIA.map((id) => [id, somar(REGRAS_NEUTRAS.tecnologias[id], t[id])])) as RegrasDeNome["tecnologias"],
    ambientes: Object.fromEntries(IDS_AMBIENTE.map((id) => [id, somar(REGRAS_NEUTRAS.ambientes[id], a[id])])) as RegrasDeNome["ambientes"],
    ocultar: somar(REGRAS_NEUTRAS.ocultar, b["ocultar-prefixos"]),
    compararSem: somar(REGRAS_NEUTRAS.compararSem, b["comparar-sem-prefixos"]),
  };
}

/** Tecnologia do cluster pelo prefixo do nome; sem regra que case, "outros". */
export function tecnologiaPeloNome(cluster: string, r: RegrasDeNome): string {
  const n = cluster.toLowerCase();
  for (const id of IDS_TECNOLOGIA) if (r.tecnologias[id].some((p) => n.startsWith(p))) return id;
  return "outros";
}

/** Ambiente de uma parte do nome (ex.: "prod", ou "prd" se o pacote declarar), ou null. */
function ambienteDaParte(parte: string, r: RegrasDeNome): IdAmbiente | null {
  for (const id of IDS_AMBIENTE) if (r.ambientes[id].includes(parte)) return id;
  return null;
}

/** Ambiente pelo fim do nome (a última parte depois de - ou _; um nome de uma parte só não conta), ou null. */
export function ambientePeloNome(nome: string, r: RegrasDeNome): IdAmbiente | null {
  const partes = nome.toLowerCase().split(/[-_]/);
  return partes.length > 1 ? ambienteDaParte(partes[partes.length - 1], r) : null;
}

/** Nome curto no mapa: sem o prefixo a ocultar e sem as partes que dizem o ambiente. */
export function nomeCurtoPeloNome(cluster: string, r: RegrasDeNome): string {
  const n = cluster.toLowerCase();
  const prefixo = r.ocultar.find((p) => n.startsWith(p));
  const resto = prefixo ? cluster.slice(prefixo.length) : cluster;
  return resto.split(/[_-]/).filter((p) => p && !ambienteDaParte(p.toLowerCase(), r)).join(" ").trim() || cluster;
}

/**
 * Nome comparável entre o inventário e o Grafana: em minúsculas, sem os prefixos declarados e com
 * o sufixo de ambiente trocado pelo id do ambiente ("loja-prd" e "k8s-loja-prod" viram "loja-prod"
 * quando o pacote declara "prd" e "k8s-").
 */
export function nomeComparavel(c: string | null | undefined, r: RegrasDeNome): string {
  let n = String(c ?? "").toLowerCase();
  const prefixo = [...r.compararSem, ...r.ocultar].find((p) => n.startsWith(p));
  if (prefixo) n = n.slice(prefixo.length);
  const m = n.match(/^(.*[-_])([^-_]+)$/);
  const amb = m ? ambienteDaParte(m[2], r) : null;
  return m && amb ? `${m[1]}${amb}` : n;
}
