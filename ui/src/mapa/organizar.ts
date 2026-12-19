/**
 * Organização do mapa estelar em três níveis, com ordem fixa (funções puras, testadas):
 *  - universo: galáxias por ambiente (DEV → HMG → PRD) ou numa grade tecnologia × ambiente;
 *  - galáxia: os clusters dela, em fileiras por tecnologia, por nome;
 *  - cluster: os hosts em órbitas por papel (managers e masters por dentro, workers, depois o resto).
 * Coordenadas no plano XZ (Y é a altura); o componente só desenha o que sai daqui.
 */

import { tecnologiaPeloNome, nomeCurtoPeloNome, type RegrasDeNome } from "../../../src/core/regras-de-nome.ts";
import { regrasDeNome } from "../nomes.ts";

export type Modo = "ambiente" | "tecnologia";
export type Sev = "ok" | "warn" | "crit" | "no-data";

export interface HostMapa { hostname: string; papel: string | null; protegido?: boolean; pior: Sev; medidas?: Array<{ metrica: string; valor: number; sev: Sev }> }
export interface ClusterMapa {
  cluster: string; ambiente: string; classe: string; pior: Sev; total: number; com_telemetria: number;
  workloads_fora?: number; hosts?: HostMapa[]; motivo?: string | null;
}

export const AMBIENTES = [
  { id: "dev", nome: "DEV" },
  { id: "staging", nome: "HMG" },
  { id: "prod", nome: "PRD" },
] as const;

export const TECNOLOGIAS = [
  { id: "k8s", nome: "Kubernetes" },
  { id: "swarm", nome: "Swarm" },
  { id: "dados", nome: "Mensageria e dados" },
  { id: "outros", nome: "Outros serviços" },
] as const;

/** Tecnologia pelo nome do cluster, pelas regras do pacote (src/core/regras-de-nome.ts); sem regra, "outros". */
export function tecnologiaDe(cluster: string, regras: RegrasDeNome = regrasDeNome()): string {
  return tecnologiaPeloNome(cluster, regras);
}

export const nomeAmbiente = (a: string) => AMBIENTES.find((x) => x.id === a)?.nome ?? a.toUpperCase();
export const nomeTecnologia = (t: string) => TECNOLOGIAS.find((x) => x.id === t)?.nome ?? t;

/** Nome curto do cluster dentro da galáxia (o ambiente e a tecnologia já estão no contexto). */
export function nomeCurto(cluster: string, regras: RegrasDeNome = regrasDeNome()): string {
  return nomeCurtoPeloNome(cluster, regras);
}

const ORDEM: Record<Sev, number> = { ok: 0, "no-data": 1, warn: 2, crit: 3 };

/** Pior estado de um conjunto: crítico > atenção > ok; só "sem dado" se nada tiver dado. */
export function piorDe(estados: Sev[]): Sev {
  if (!estados.length) return "no-data";
  if (estados.includes("crit")) return "crit";
  if (estados.includes("warn")) return "warn";
  if (estados.every((e) => e === "no-data")) return "no-data";
  return "ok";
}

export interface Galaxia {
  chave: string; titulo: string; subtitulo: string; ambiente: string; tecnologia: string | null;
  clusters: ClusterMapa[]; pior: Sev; x: number; z: number; raio: number;
  contagem: { crit: number; warn: number; semDado: number };
}

export function chaveGalaxia(modo: Modo, ambiente: string, tecnologia: string | null) {
  return modo === "ambiente" ? `amb:${ambiente}` : `tec:${tecnologia}:${ambiente}`;
}

/**
 * As galáxias do universo. `retrato` (tela mais alta que larga): por ambiente, viram uma coluna em
 * profundidade, e a câmera olha de cima; assim cada uma ganha a largura toda e o próprio rótulo.
 */
export function galaxias(clusters: ClusterMapa[], modo: Modo, retrato = false): Galaxia[] {
  const out: Galaxia[] = [];
  const contar = (cs: ClusterMapa[]) => ({
    crit: cs.filter((c) => c.pior === "crit").length,
    warn: cs.filter((c) => c.pior === "warn").length,
    semDado: cs.filter((c) => c.com_telemetria === 0).length,
  });
  if (modo === "ambiente") {
    AMBIENTES.forEach((a, i) => {
      const cs = clusters.filter((c) => c.ambiente === a.id);
      if (!cs.length) return;
      out.push({
        chave: chaveGalaxia(modo, a.id, null), titulo: `Ambiente ${a.nome}`, subtitulo: `${cs.length} clusters · ${cs.reduce((s, c) => s + c.total, 0)} hosts`,
        ambiente: a.id, tecnologia: null, clusters: cs, pior: piorDe(cs.map((c) => c.pior)),
        x: retrato ? 0 : (i - 1) * 9.5, z: retrato ? (i - 1) * 9.8 : 0, raio: 3.7, contagem: contar(cs),
      });
    });
    return out;
  }
  const linhas = TECNOLOGIAS.filter((t) => clusters.some((c) => tecnologiaDe(c.cluster) === t.id));
  linhas.forEach((t, li) => AMBIENTES.forEach((a, ci) => {
    const cs = clusters.filter((c) => c.ambiente === a.id && tecnologiaDe(c.cluster) === t.id);
    if (!cs.length) return;
    out.push({
      chave: chaveGalaxia(modo, a.id, t.id), titulo: `${t.nome} ${a.nome}`, subtitulo: `${cs.length} clusters · ${cs.reduce((s, c) => s + c.total, 0)} hosts`,
      ambiente: a.id, tecnologia: t.id, clusters: cs, pior: piorDe(cs.map((c) => c.pior)),
      x: (ci - 1) * 8.6, z: (li - (linhas.length - 1) / 2) * 6.2, raio: 2.3, contagem: contar(cs),
    });
  }));
  return out;
}

export interface EstrelaCluster { c: ClusterMapa; x: number; z: number; tamanho: number }
export interface Fileira { titulo: string; x: number; z: number }

/** Clusters de uma galáxia em fileiras por tecnologia (até 6 por linha), centradas. */
export function sistemaDaGalaxia(g: Galaxia): { estrelas: EstrelaCluster[]; fileiras: Fileira[]; extensao: number; meiaLargura: number; meiaProfundidade: number } {
  const POR_LINHA = 6, DX = 6.1, DZ = 3.9;
  const grupos = TECNOLOGIAS.map((t) => ({ t, cs: g.clusters.filter((c) => tecnologiaDe(c.cluster) === t.id).sort((a, b) => a.cluster.localeCompare(b.cluster)) }))
    .filter((x) => x.cs.length);
  const linhas: Array<{ titulo: string; cs: ClusterMapa[] }> = [];
  for (const gr of grupos) for (let i = 0; i < gr.cs.length; i += POR_LINHA) {
    linhas.push({ titulo: i === 0 ? gr.t.nome : "", cs: gr.cs.slice(i, i + POR_LINHA) });
  }
  const largura = Math.max(...linhas.map((l) => l.cs.length), 1);
  const estrelas: EstrelaCluster[] = [], fileiras: Fileira[] = [];
  linhas.forEach((l, li) => {
    const z = (li - (linhas.length - 1) / 2) * DZ;
    if (l.titulo) fileiras.push({ titulo: l.titulo, x: -((largura - 1) / 2) * DX - 4.2, z });
    l.cs.forEach((c, i) => estrelas.push({ c, x: (i - (l.cs.length - 1) / 2) * DX, z, tamanho: 0.28 + Math.sqrt(c.total) * 0.13 }));
  });
  // Largura e profundidade separadas: a câmera enquadra cada uma no seu eixo, então afastar
  // as estrelas na horizontal não afasta a câmera numa tela larga.
  const meiaLargura = ((largura - 1) / 2) * DX + 6.4;   // + rótulo da fileira à esquerda
  const meiaProfundidade = ((linhas.length - 1) / 2) * DZ + 2.4;
  const extensao = Math.max(meiaLargura, meiaProfundidade * 1.45);
  return { estrelas, fileiras, extensao, meiaLargura, meiaProfundidade };
}

export const ANEIS = [
  { id: "controle", nome: "managers e masters", papeis: ["managers", "masters"] },
  { id: "workers", nome: "workers", papeis: ["workers"] },
  { id: "outros", nome: "outros papéis", papeis: null },
] as const;

export interface PlanetaHost { h: HostMapa; anel: number; raio: number; angulo: number }

/** Hosts em anéis por papel; só os anéis com host, espaçados a partir do centro. */
export function orbitasDoCluster(c: ClusterMapa): { planetas: PlanetaHost[]; aneis: Array<{ nome: string; raio: number }>; extensao: number } {
  const hosts = [...(c.hosts ?? [])].sort((a, b) => a.hostname.localeCompare(b.hostname));
  const deAnel = (h: HostMapa) => ANEIS.findIndex((a) => a.papeis === null || (a.papeis as readonly string[]).includes(h.papel ?? ""));
  const usados = ANEIS.map((_, i) => hosts.filter((h) => deAnel(h) === i)).map((hs, i) => ({ i, hs })).filter((x) => x.hs.length);
  const planetas: PlanetaHost[] = [], aneis: Array<{ nome: string; raio: number }> = [];
  let raio = 0.3;
  usados.forEach(({ i, hs }, k) => {
    // Cada anel fica 2,1 além do anterior, mais folga se tiver muitos hosts (rótulos não se empilham).
    raio += 2.1 + Math.max(0, hs.length - 8) * 0.14;
    aneis.push({ nome: ANEIS[i].nome, raio });
    hs.forEach((h, j) => planetas.push({ h, anel: k, raio, angulo: (j / hs.length) * Math.PI * 2 + k * 0.5 }));
  });
  return { planetas, aneis, extensao: (aneis.at(-1)?.raio ?? 2.4) + 1.4 };
}

/** A que cluster (e host) uma missão se refere, pelo contexto dela. */
export function alvoDaMissao(ref: string | null | undefined, clusters: ClusterMapa[]): { cluster: string; host: string | null } | null {
  if (!ref) return null;
  for (const c of clusters) {
    const h = c.hosts?.find((x) => ref.toUpperCase().includes(x.hostname.toUpperCase()));
    if (h) return { cluster: c.cluster, host: h.hostname };
  }
  const c = [...clusters].sort((a, b) => b.cluster.length - a.cluster.length).find((x) => ref.includes(x.cluster));
  return c ? { cluster: c.cluster, host: null } : null;
}

export function ordemSev(s: Sev) { return ORDEM[s]; }
