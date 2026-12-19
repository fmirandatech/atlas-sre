/**
 * "Abrir chamado" a partir de um alerta do Grafana (porte do legado). Só pelo botão da tela Alertas,
 * depois do clique do operador, que lê e pode editar o rascunho. Cria o chamado pela API do sistema de
 * chamados (chamados.api) com a conta do operador, atribuído a ele, pelo modelo de campos do pacote.
 * Um chamado por grupo: se já existe (no Atlas ou pela JQL do pacote), liga e não cria outro.
 */
import { adfDoTexto } from "../chamados/comentar.ts";
import { jiraApi, type JiraApi } from "../chamados/jira-api.ts";
import type { MapaChamados } from "../chamados/mapeamento.ts";
import type { GrupoAlerta } from "./agrupar.ts";
import type { MapaAlertas } from "./mapa.ts";

export class ChamadoInvalido extends Error {}
type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface DepsChamadoAlerta {
  mapa: MapaAlertas; chamados: MapaChamados | null; q: Q; api?: JiraApi;
  extras?: { aoAbrirChamado?: (chamado: string, alerta: string, link: string, alvo: string | null) => Promise<void> | void };
}

const ROTULO_AMB: Record<string, string> = { prod: "produção", staging: "homologação", dev: "desenvolvimento", fea: "feature" };
const semTravessao = (t: string) => t.replace(/\s*[—–]\s*/g, ", ");
const quando = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
function listar(itens: string[], max = 3): string {
  const u = [...new Set(itens)];
  if (u.length <= max) return u.length > 1 ? `${u.slice(0, -1).join(", ")} e ${u.at(-1)}` : (u[0] ?? "");
  return `${u.slice(0, max).join(", ")} e mais ${u.length - max}`;
}

/** Rascunho: resumo e descrição de 3 a 6 linhas, só fatos, sem travessão. Pura. */
export function rascunhoChamado(g: GrupoAlerta): { resumo: string; descricao: string } {
  const nome = g.cluster && !g.nome.includes(`[${g.cluster}]`) ? `${g.nome} [${g.cluster}]` : g.nome;
  const resumo = semTravessao(`Alerta Grafana: ${nome}`).slice(0, 200);
  const alvos = g.ocorrencias.map((o) => o.alvo).filter((a) => a && a !== "-");
  const hosts = new Set(alvos.map((a) => a.split(" ")[0]));
  const valores = g.ocorrencias.map((o) => o.valor).filter(Boolean) as string[];
  const linhas = [
    `${g.ocorrencias.length > 1 ? g.nome : (g.resumo ?? g.nome)}. Alerta do Grafana disparando desde ${quando(g.desde)}.`,
    `Alvo: ${alvos.length ? listar(alvos) : g.cluster ?? "-"}${g.ocorrencias.length > 1 ? ` (${hosts.size < g.ocorrencias.length && hosts.size > 1 ? `${hosts.size} alvos, ` : ""}${g.ocorrencias.length} ocorrências)` : ""}${valores.length === 1 ? `, valor medido ${valores[0]}` : ""}.`,
    `Ambiente: ${ROTULO_AMB[g.ambiente ?? ""] ?? g.ambiente ?? "não informado"}, severidade ${g.severidade === "critica" ? "crítica" : "aviso"}.`,
    g.causa ? `Causa provável: ${g.causa}` : null,
    g.acao ? `Ação sugerida: ${g.acao}` : null,
    `Regra no Grafana: ${g.link}`,
  ].filter(Boolean) as string[];
  return { resumo, descricao: semTravessao(linhas.join("\n")) };
}

/** Os campos da criação: o modelo do pacote com {resumo}, {descricao_adf}, {chave}, {prioridade} e {eu}. Pura. */
export function camposDoChamado(m: MapaAlertas, g: GrupoAlerta, resumo: string, descricao: string, eu: string): { fields: Record<string, unknown> } {
  if (!m.chamado) throw new ChamadoInvalido("o pacote não declara alertas.chamado");
  const vars: Record<string, string> = { resumo, chave: g.chave.slice(0, 255), prioridade: m.chamado.prioridade[g.severidade] ?? m.chamado.prioridade.aviso ?? "", eu };
  const adf = adfDoTexto(descricao, new Map());
  const preencher = (v: unknown): unknown => {
    if (v === "{descricao_adf}") return adf;
    if (typeof v === "string") return v.replace(/\{([a-z_]+)\}/g, (s, k) => (k in vars ? vars[k] : s));
    if (Array.isArray(v)) return v.map(preencher);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, preencher(x)]));
    return v;
  };
  return { fields: preencher(m.chamado.campos) as Record<string, unknown> };
}

const CHAVE = /^[a-z0-9_-]{1,250}$/;
const api = (d: DepsChamadoAlerta) => {
  if (d.api) return d.api;
  if (!d.chamados?.api) throw new ChamadoInvalido("o pacote não declara chamados.api: não há como abrir o chamado");
  return jiraApi(d.chamados);
};
const urlDe = (d: DepsChamadoAlerta, k: string) => (d.chamados?.url ?? "{chave}").replace("{chave}", k);

async function grupo(d: DepsChamadoAlerta, chave: string): Promise<{ g: GrupoAlerta; chamado_key: string | null }> {
  if (!CHAVE.test(chave)) throw new ChamadoInvalido("alerta inválido");
  const [r] = await d.q<any>(`SELECT dados, chamado_key, chamado_em FROM atlas.alertas_grafana WHERE chave=$1`, [chave]);
  if (!r) throw new ChamadoInvalido("alerta não encontrado (o Atlas ainda não leu este alerta?)");
  return { g: r.dados, chamado_key: r.chamado_key };
}

/** Chamado aberto (não concluído) achado pela JQL do pacote. A chave já passou pelo regex: só [a-z0-9_-]. */
async function chamadoExistente(d: DepsChamadoAlerta, chave: string): Promise<string | null> {
  const jql = d.mapa.chamado!.existente.replace(/\{chave\}/g, chave);
  const r = await api(d)("GET", `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&fields=summary&maxResults=1`);
  return r?.issues?.[0]?.key ?? null;
}

export async function rascunho(d: DepsChamadoAlerta, chave: string) {
  const { g, chamado_key } = await grupo(d, chave);
  const existente = chamado_key ?? (d.mapa.chamado ? await chamadoExistente(d, chave).catch(() => null) : null);
  return { ...rascunhoChamado(g), existente, epico: d.mapa.chamado?.epico ?? null };
}

export async function abrirChamado(d: DepsChamadoAlerta, chave: string, resumo: string, descricao: string) {
  if (!CHAVE.test(chave)) throw new ChamadoInvalido("alerta inválido");
  if (!d.mapa.chamado) throw new ChamadoInvalido("o pacote não declara alertas.chamado");
  const r = String(resumo ?? "").trim(), ds = String(descricao ?? "").trim();
  if (r.length < 10 || r.length > 200) throw new ChamadoInvalido("o resumo precisa ter de 10 a 200 caracteres");
  if (ds.length < 20 || ds.length > 3000) throw new ChamadoInvalido("a descrição precisa ter de 20 a 3000 caracteres");
  const { g, chamado_key } = await grupo(d, chave);
  if (chamado_key) return { ok: false, ja_existia: true, chave: chamado_key, url: urlDe(d, chamado_key) };
  // Trava contra clique duplo: só um pedido por vez reserva o grupo (libera em 2 minutos se algo travar).
  const [reserva] = await d.q<any>(
    `UPDATE atlas.alertas_grafana SET chamado_em=now()
      WHERE chave=$1 AND chamado_key IS NULL AND (chamado_em IS NULL OR chamado_em < now() - interval '2 minutes')
      RETURNING chave`, [chave]);
  if (!reserva) throw new ChamadoInvalido("já há um pedido de abertura em andamento para este alerta");
  try {
    const existente = await chamadoExistente(d, chave);
    if (existente) {
      await d.q(`UPDATE atlas.alertas_grafana SET chamado_key=$2 WHERE chave=$1`, [chave, existente]);
      return { ok: false, ja_existia: true, chave: existente, url: urlDe(d, existente) };
    }
    const eu = String((await api(d)("GET", "/rest/api/3/myself"))?.accountId ?? "");
    if (!eu) throw new Error("não consegui saber quem é o operador no sistema de chamados");
    const criado = await api(d)("POST", "/rest/api/3/issue", camposDoChamado(d.mapa, g, semTravessao(r), semTravessao(ds), eu));
    await d.q(`UPDATE atlas.alertas_grafana SET chamado_key=$2, chamado_em=now() WHERE chave=$1`, [chave, criado.key]);
    const alvo = g.ocorrencias.length === 1 ? g.ocorrencias[0].alvo.split(" ")[0] : null;
    try { await d.extras?.aoAbrirChamado?.(criado.key, g.nome, g.link, alvo); } catch { /* o registro no diário não desfaz o chamado */ }
    return { ok: true, ja_existia: false, chave: String(criado.key), url: urlDe(d, criado.key) };
  } catch (e: any) {
    // Resultado incerto (a conexão caiu no POST): a reserva fica e expira em 2 minutos, para não abrir dois.
    if (/não sei se/.test(String(e?.message))) throw new Error(`${e.message}. Confira no sistema de chamados antes de tentar de novo.`);
    await d.q(`UPDATE atlas.alertas_grafana SET chamado_em=NULL WHERE chave=$1 AND chamado_key IS NULL`, [chave]);
    throw e;
  }
}

/** Contexto da missão despachada sobre um alerta (antes de virar chamado). */
export async function contextoGrafana(d: DepsChamadoAlerta, chave: string | null): Promise<{ titulo: string; texto: string }> {
  if (!chave) return { titulo: "alerta do Grafana", texto: "Nenhum alerta indicado." };
  let gr: { g: GrupoAlerta; chamado_key: string | null };
  try { gr = await grupo(d, chave); }
  catch (e) { if (e instanceof ChamadoInvalido) return { titulo: `alerta ${chave}`, texto: `O alerta ${chave} não está no Atlas (inválido ou ainda não lido).` }; throw e; }
  const { g, chamado_key } = gr;
  const oc = g.ocorrencias.slice(0, 20).map((o) => `- ${o.alvo}${o.valor ? ` · valor ${o.valor}` : ""}${o.resumo ? ` · ${o.resumo}` : ""} · desde ${quando(o.desde)}`);
  const texto = [
    `# Alerta do Grafana: ${g.nome}`,
    `Regra ${g.regra_uid ?? "-"} (pasta ${g.pasta ?? "-"}), cluster ${g.cluster ?? "-"}, ambiente ${ROTULO_AMB[g.ambiente ?? ""] ?? g.ambiente ?? "não informado"}, severidade ${g.severidade}, domínio ${g.dominio ?? "-"}.`,
    `Disparando desde ${quando(g.desde)}. Link: ${g.link}`,
    g.causa ? `Causa provável (anotação da regra): ${g.causa}` : "",
    g.acao ? `Ação sugerida (anotação da regra): ${g.acao}` : "",
    `\n## Ocorrências (${g.ocorrencias.length})`, ...oc,
    chamado_key ? `\nJá existe o chamado ${chamado_key} para este alerta.` : "\nAinda não há chamado para este alerta. Se for preciso, sugira abrir: quem abre é o operador, pelo botão da tela Alertas.",
    "\nUse as consultas ao Prometheus/Loki do Grafana para medir a causa. Só leitura.",
  ].filter(Boolean).join("\n");
  return { titulo: `alerta do Grafana: ${g.nome}`, texto };
}

/** As dependências reais nesta instância; null se o pacote não declara alertas. */
export async function depsDeAlertas(): Promise<DepsChamadoAlerta | null> {
  const { pastaDaMissao } = await import("../motores/ambiente.ts");
  const { lerMapaAlertas } = await import("./mapa.ts");
  const pasta = pastaDaMissao();
  const mapa = lerMapaAlertas(pasta);
  if (!mapa) return null;
  const { lerMapaChamados } = await import("../chamados/mapeamento.ts");
  const { q } = await import("../../db/client.ts");
  const { extrasDoNucleo } = await import("../chamados/deps.ts");
  return { mapa, chamados: lerMapaChamados(pasta), q: q as any, extras: await extrasDoNucleo() };
}

/** Rotas do núcleo, no mesmo caminho e formato do legado. */
export function rotasAlertas(deps: () => Promise<DepsChamadoAlerta | null>): Record<string, (u: URL, b: any, p: Record<string, string>) => Promise<{ status: number; corpo: unknown }>> {
  const sem = { status: 404, corpo: { erro: "este pacote não declara alertas (alertas: no .atlas/pacote.yaml)" } };
  const seguro = async (f: () => Promise<{ status: number; corpo: unknown }>) => {
    try { return await f(); } catch (e: any) { if (e instanceof ChamadoInvalido) return { status: 400, corpo: { erro: e.message } }; throw e; }
  };
  return {
    "GET /grafana/alertas/:chave/rascunho": async (_u, _b, p) => {
      const d = await deps(); if (!d) return sem;
      return seguro(async () => ({ status: 200, corpo: await rascunho(d, p.chave) }));
    },
    "POST /grafana/alertas/:chave/chamado": async (_u, b, p) => {
      const d = await deps(); if (!d) return sem;
      return seguro(async () => { const r = await abrirChamado(d, p.chave, String(b?.resumo ?? ""), String(b?.descricao ?? "")); return { status: r.ja_existia ? 409 : 201, corpo: r }; });
    },
  };
}
