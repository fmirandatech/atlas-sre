/**
 * Catálogo de ações (actions/*.yaml) e a decisão "esta ação se aplica a este
 * finding?". Funções puras, cobertas por teste.
 *
 * Travas que nenhuma configuração desliga:
 *  - só classe `nao-prod` do inventário; produção, protegido e host desconhecido
 *    nunca casam;
 *  - parâmetros vindos do finding (host, mountpoint, serviço) passam por regex
 *    antes de entrar num comando: nada de texto livre no shell remoto;
 *  - lista `nunca` da ação (ex.: serviços rabbit/redis/traefik).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

export const AcaoSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  descricao: z.string(),
  runbook: z.string(),
  quando: z.object({
    fonte: z.enum(["swarm", "prometheus", "kube"]),
    familia: z.string().optional(),
    tipo: z.string().optional(),
    metrica: z.string().optional(),
    zerado: z.boolean().optional(),
    clusters: z.string(),
    idade_min: z.number().min(0),
  }),
  nunca: z.array(z.string()).default([]),
  alvo: z.enum(["host", "manager"]),
  parametros: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  medir: z.string(),
  comando: z.string(),
  verificar: z.string(),
  desfazer: z.string(),
  risco: z.string(),
  limite_por_dia: z.number().int().min(1),
});
export type Acao = z.infer<typeof AcaoSchema>;

export function carregarCatalogo(dir: string): Acao[] {
  return readdirSync(dir).filter((a) => a.endsWith(".yaml")).sort()
    .map((a) => AcaoSchema.parse(parseYaml(readFileSync(join(dir, a), "utf8"))));
}

/** Catálogo somado de várias pastas (uma por pacote). Id repetido: vale o primeiro. */
export function carregarCatalogos(dirs: string[]): Acao[] {
  const vistos = new Set<string>();
  return dirs.filter((d) => existsSync(d)).flatMap(carregarCatalogo).filter((a) => !vistos.has(a.id) && !!vistos.add(a.id));
}

export interface FindingExec {
  id: number; fingerprint: string; source: string; familia: string | null; hostname: string | null;
  cluster: string | null; evidencia: Record<string, any> | null; first_seen: string | Date;
}
export interface HostInv { hostname: string; classe: string; protegido: boolean; cluster: string }

export interface Plano {
  acao: Acao; finding_id: number; alvo: "host" | "manager"; host: string | null; cluster: string;
  params: Record<string, string>; comandos: { medir: string; comando: string; verificar: string; desfazer: string };
}
export type Decisao = { ok: true; plano: Plano } | { ok: false; motivo: string } | null;

const SEGURO = {
  host: /^[A-Z0-9][A-Z0-9-]{2,30}$/,
  mount: /^\/[A-Za-z0-9._\/-]{0,80}$/,
  servico: /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/,
  desejado: /^\d{1,3}$/,
  retencao: /^\d{1,4}h$/,
};

function preencher(tpl: string, p: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => {
    if (!(k in p)) throw new Error(`parâmetro {${k}} sem valor`);
    return p[k];
  });
}

/** Ref do fingerprint: "swarm:swarm-staging:service:api_dev" -> "api_dev". */
const refDe = (fp: string) => fp.split(":").slice(3).join(":");

/**
 * null = a ação não tem nada a ver com este finding.
 * {ok:false} = casaria, mas uma trava bloqueou (fica registrado como "bloqueada").
 */
export function decidir(acao: Acao, f: FindingExec, inv: Map<string, HostInv>, agora = new Date()): Decisao {
  const w = acao.quando;
  const ev = f.evidencia ?? {};
  // 1. casa com o gatilho?
  if (w.fonte !== f.source) return null;
  if (w.familia && w.familia !== f.familia) return null;
  if (w.tipo && w.tipo !== ev.kind) return null;
  if (w.zerado !== undefined && Boolean(ev.zerado) !== w.zerado) return null;
  let mount: string | null = null;
  if (w.metrica) {
    const metrica = f.fingerprint.split(":").slice(2).join(":");    // host:H:disk:/var -> disk:/var
    if (!new RegExp(w.metrica).test(metrica)) return null;
    mount = metrica.startsWith("disk:") ? metrica.slice(5) : null;
  }
  if (!f.cluster || !new RegExp(w.clusters).test(f.cluster)) return null;

  // 2. travas
  if ((agora.getTime() - new Date(f.first_seen).getTime()) / 60000 < w.idade_min) {
    return { ok: false, motivo: `finding com menos de ${w.idade_min} min` };
  }
  if (acao.alvo === "host") {
    const h = f.hostname ? inv.get(f.hostname) : undefined;
    if (!h) return { ok: false, motivo: "host fora do inventário (tratado como produção)" };
    if (h.protegido) return { ok: false, motivo: "host protegido no inventário" };
    if (h.classe !== "nao-prod") return { ok: false, motivo: "host de produção" };
  } else {
    const doCluster = [...inv.values()].filter((h) => h.cluster === f.cluster);
    if (!doCluster.length || doCluster.some((h) => h.classe !== "nao-prod")) {
      return { ok: false, motivo: "cluster com host de produção ou fora do inventário" };
    }
  }
  const servico = acao.alvo === "manager" ? refDe(f.fingerprint) : null;
  const alvoNome = `${servico ?? ""} ${f.hostname ?? ""}`.toLowerCase();
  const proibido = acao.nunca.find((n) => alvoNome.includes(n.toLowerCase()));
  if (proibido) return { ok: false, motivo: `bloqueado pela lista "nunca" da ação (${proibido})` };

  // 3. parâmetros, validados
  const params: Record<string, string> = {};
  if (f.hostname) params.host = f.hostname;
  if (mount) params.mount = mount;
  if (servico) params.servico = servico;
  if (ev.desejado !== undefined) params.desejado = String(ev.desejado);
  for (const [nome, porCluster] of Object.entries(acao.parametros ?? {})) {
    params[nome] = porCluster[f.cluster] ?? porCluster.padrao;
  }
  for (const [k, v] of Object.entries(params)) {
    const re = SEGURO[k as keyof typeof SEGURO];
    if (!re || !re.test(v)) return { ok: false, motivo: `parâmetro ${k} com valor inseguro: ${JSON.stringify(v)}` };
  }
  try {
    return {
      ok: true,
      plano: {
        acao, finding_id: f.id, alvo: acao.alvo, host: f.hostname, cluster: f.cluster, params,
        comandos: {
          medir: preencher(acao.medir, params), comando: preencher(acao.comando, params),
          verificar: preencher(acao.verificar, params),
          desfazer: acao.desfazer.includes("{") ? preencher(acao.desfazer, params) : acao.desfazer,
        },
      },
    };
  } catch (e) {
    return { ok: false, motivo: e instanceof Error ? e.message : String(e) };
  }
}
