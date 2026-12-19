/**
 * Agrupamento dos alertas do Alertmanager do Grafana (porte do legado): um grupo por regra + cluster,
 * com a chave do modelo do pacote, a severidade mais alta, o "desde" mais antigo e cada alvo uma vez.
 * Puro, testado.
 */
import type { MapaAlertas } from "./mapa.ts";

export interface AlertaBruto {
  labels: Record<string, string>; annotations?: Record<string, string>; startsAt: string; fingerprint: string; generatorURL?: string;
  status?: { state?: string; silencedBy?: string[]; inhibitedBy?: string[] };
}
export interface Ocorrencia { alvo: string; resumo: string | null; valor: string | null; desde: string }
export interface GrupoAlerta {
  chave: string; regra_uid: string | null; nome: string; severidade: string; ambiente: string | null; dominio: string | null;
  cluster: string | null; pasta: string | null; resumo: string | null; causa: string | null; acao: string | null;
  quer_chamado: boolean; silenciado: boolean; desde: string; link: string; ocorrencias: Ocorrencia[];
}

/** Chave do grupo pelo modelo do pacote, limpa como o template do Grafana. */
export function chaveDoGrupo(m: MapaAlertas, l: Record<string, string>): string {
  const c = m.chave.replace(/\{([A-Za-z0-9_]+)\}/g, (_, k) => l[k] ?? "").replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase().slice(0, 250);
  return c.replace(/-/g, "") ? c : "alerta-sem-nome";
}

/** Casa um regex com o uid OU o nome da regra (testados separados, como na tela). */
export function casaRegra(re: string | null, l: { __alert_rule_uid__?: string; alertname?: string; regra_uid?: string | null; nome?: string }): boolean {
  if (!re) return false;
  const r = new RegExp(re, "i");
  return [l.__alert_rule_uid__ ?? l.regra_uid ?? "", l.alertname ?? l.nome ?? ""].some((x) => x && r.test(x));
}

export function ambienteDoAlerta(m: MapaAlertas, l: Record<string, string>): string | null {
  const a = m.rotulos.ambiente;
  for (const r of a.por_regex) if (new RegExp(r.regex, "i").test(r.rotulos.map((k) => l[k] ?? "").join(" ").toLowerCase())) return r.valor;
  return a.valores[(l[a.rotulo] ?? "").toLowerCase()] ?? null;
}

/** O generatorURL aponta para o endereço interno; o link abre pelo endereço público. */
export function linkDaRegra(base: string, uid: string | null, gerador?: string): string {
  if (uid) return `${base.replace(/\/+$/, "")}/alerting/grafana/${encodeURIComponent(uid)}/view`;
  return gerador ?? base;
}

const valorDe = (a: AlertaBruto): string | null => {
  try {
    const v = JSON.parse(a.annotations?.__values__ ?? "null");
    const n = v && (v.A ?? Object.values(v)[0]);
    return typeof n === "number" ? (Math.abs(n) >= 100 ? n.toFixed(0) : n.toFixed(2).replace(/\.?0+$/, "")) : null;
  } catch { return null; }
};
const ORD_SEV: Record<string, number> = { critica: 2, critical: 2, aviso: 1, warning: 1 };
const primeiro = (o: Record<string, string> | undefined, ks: string[]) => { for (const k of ks) if (o?.[k]) return o[k]; return null; };

export function agruparAlertas(m: MapaAlertas, brutos: AlertaBruto[]): GrupoAlerta[] {
  const por = new Map<string, GrupoAlerta>();
  const R = m.rotulos;
  for (const a of brutos) {
    const st = a.status?.state ?? "active";
    if (st !== "active" && st !== "suppressed") continue;
    const l = a.labels ?? {};
    if (casaRegra(m.ignorar, l)) continue;
    const nome = l.alertname ?? "alerta sem nome";
    const chave = chaveDoGrupo(m, l);
    const base = primeiro(l, R.alvo) ?? "-";
    const oc: Ocorrencia = {
      alvo: `${base}${l.mountpoint ? ` ${l.mountpoint}` : ""}${l.namespace && !l.pod && l.deployment ? ` (${l.namespace})` : ""}`,
      resumo: primeiro(a.annotations, m.anotacoes.resumo), valor: valorDe(a), desde: a.startsAt,
    };
    const sev = primeiro(l, R.severidade) ?? "aviso";
    const causa = m.anotacoes.causa ? a.annotations?.[m.anotacoes.causa] ?? null : null;
    const acao = m.anotacoes.acao ? a.annotations?.[m.anotacoes.acao] ?? null : null;
    const g = por.get(chave);
    if (!g) {
      por.set(chave, {
        chave, regra_uid: l.__alert_rule_uid__ ?? null, nome, severidade: sev, ambiente: ambienteDoAlerta(m, l),
        dominio: R.dominio ? l[R.dominio] ?? null : null, cluster: l[R.cluster] ?? null, pasta: R.pasta ? l[R.pasta] ?? null : null,
        resumo: oc.resumo, causa, acao, quer_chamado: !!R.quer_chamado && l[R.quer_chamado.rotulo] === R.quer_chamado.valor,
        silenciado: st === "suppressed", desde: a.startsAt, link: linkDaRegra(m.grafana.url, l.__alert_rule_uid__ ?? null, a.generatorURL), ocorrencias: [oc],
      });
      continue;
    }
    if (!g.ocorrencias.some((o) => o.alvo === oc.alvo && o.resumo === oc.resumo)) g.ocorrencias.push(oc);
    if ((ORD_SEV[sev] ?? 0) > (ORD_SEV[g.severidade] ?? 0)) g.severidade = sev;
    if (a.startsAt < g.desde) g.desde = a.startsAt;
    g.silenciado &&= st === "suppressed";
    g.causa ??= causa;
    g.acao ??= acao;
  }
  for (const g of por.values()) g.ocorrencias.sort((x, y) => x.alvo.localeCompare(y.alvo));
  return [...por.values()].sort((a, b) => (ORD_SEV[b.severidade] ?? 0) - (ORD_SEV[a.severidade] ?? 0) || a.desde.localeCompare(b.desde));
}
