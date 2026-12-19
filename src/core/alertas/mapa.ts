/**
 * Mapa dos alertas do Grafana (bloco `alertas:` do .atlas/pacote.yaml): onde ler, como agrupar e de
 * quais rótulos e anotações saem severidade, ambiente, alvo, causa e ação; e o modelo do chamado
 * que o botão "abrir chamado" cria. O núcleo faz a leitura e a lógica; o pacote só declara.
 */
import { lerYamlDoPacote } from "../demanda/mapa.ts";
import { credencialDe } from "../chamados/mapeamento.ts";

export interface MapaAlertas {
  grafana: { url: string; credencial: { arquivo: string; token: string } };
  chave: string;
  ignorar: string | null;
  /** Alerta que dispara sempre (prova de vida): sem ele na leitura, nada é resolvido. */
  batimento: string | null;
  rotulos: {
    severidade: string[];
    ambiente: { rotulo: string; valores: Record<string, string>; por_regex: { rotulos: string[]; regex: string; valor: string }[] };
    dominio: string | null; cluster: string; pasta: string | null;
    quer_chamado: { rotulo: string; valor: string } | null;
    alvo: string[];
  };
  anotacoes: { resumo: string[]; causa: string | null; acao: string | null };
  chamado: { campos: Record<string, unknown>; existente: string; prioridade: Record<string, string>; epico: string | null } | null;
}

const lista = (v: unknown, padrao: string[]) => (Array.isArray(v) ? v.map(String) : typeof v === "string" ? [v] : padrao);

export function lerMapaAlertas(pasta: string): MapaAlertas | null {
  const a = lerYamlDoPacote(pasta).alertas;
  if (!a) return null;
  const erro = (m: string): never => { throw new Error(`.atlas/pacote.yaml: alertas.${m}`); };
  const url = String(a.grafana?.url ?? "").replace(/\/+$/, "");
  let u: URL | null = null;
  try { u = new URL(url); } catch { /* abaixo */ }
  const local = !!u && ["127.0.0.1", "localhost"].includes(u.hostname);
  if (!u || !(u.protocol === "https:" || (local && u.protocol === "http:"))) erro("grafana.url precisa ser https (o token vai junto)");
  const cr = credencialDe({ ...(a.grafana?.credencial ?? {}), usuario: "X" }, "alertas.grafana");
  const re = (s: unknown, campo: string) => { try { new RegExp(String(s), "i"); } catch { erro(`${campo} não é um regex válido`); } return String(s); };
  const r = a.rotulos ?? {};
  const amb = r.ambiente ?? {};
  const ch = a.chamado;
  if (ch && (typeof ch.existente !== "string" || !ch.existente.includes("{chave}") || typeof ch.campos !== "object")) erro("chamado precisa de campos e de existente com {chave}");
  if (ch && !JSON.stringify(ch.campos).includes("{chave}")) erro("chamado.campos precisa gravar {chave} (num rótulo, por exemplo): é por ele que a JQL acha o chamado criado");
  return {
    grafana: { url, credencial: { arquivo: cr.arquivo, token: cr.token } },
    chave: String(a.chave ?? "alerta-{alertname}-{cluster}"),
    ignorar: a.ignorar ? re(a.ignorar, "ignorar") : null,
    batimento: a.batimento ? re(a.batimento, "batimento") : null,
    rotulos: {
      severidade: lista(r.severidade, ["severity"]),
      ambiente: { rotulo: String(amb.rotulo ?? "ambiente"), valores: Object.fromEntries(Object.entries(amb.valores ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)])),
        por_regex: (Array.isArray(amb.por_regex) ? amb.por_regex : []).map((x: any, i: number) => ({ rotulos: lista(x?.rotulos, []), regex: re(x?.regex, `rotulos.ambiente.por_regex[${i}].regex`), valor: String(x?.valor ?? "") })) },
      dominio: r.dominio ? String(r.dominio) : null, cluster: String(r.cluster ?? "cluster"), pasta: r.pasta ? String(r.pasta) : null,
      quer_chamado: r.quer_chamado?.rotulo ? { rotulo: String(r.quer_chamado.rotulo), valor: String(r.quer_chamado.valor ?? "sim") } : null,
      alvo: lista(r.alvo, ["instance", "pod", "deployment", "service", "cluster"]),
    },
    anotacoes: { resumo: lista(a.anotacoes?.resumo, ["summary"]), causa: a.anotacoes?.causa ? String(a.anotacoes.causa) : null, acao: a.anotacoes?.acao ? String(a.anotacoes.acao) : null },
    chamado: ch ? { campos: ch.campos, existente: ch.existente, prioridade: Object.fromEntries(Object.entries(ch.prioridade ?? {}).map(([k, v]) => [k, String(v)])), epico: ch.epico ? String(ch.epico) : null } : null,
  };
}
