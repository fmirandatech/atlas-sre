/**
 * Encaminhar um chamado a outro time (porte do legado). A missão só PROPÕE (grava pendente); o
 * operador aprova na tela Encaminhamentos e só então o núcleo, pela API do sistema de chamados:
 * entra em atendimento se preciso, transfere com o campo de time e o comentário, aplica o rótulo.
 * Transições, campo, rótulo e times vêm do mapa do pacote.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { mencoes } from "./bola.ts";
import { jiraApi, type JiraApi } from "./jira-api.ts";
import type { MapaChamados } from "./mapeamento.ts";

export class PropostaInvalida extends Error {}
type Q = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface DepsEncaminhar {
  mapa: MapaChamados; pasta: string; q: Q; api?: JiraApi;
  extras?: { aoEncaminhar?: (chave: string, time: string, motivo: string, host: string | null, comentario: string, url: string) => Promise<void> | void };
}
export interface Time { id: string; nome: string }
export interface Times { proprio: Time | null; destinos: Time[] }
export interface Proposta { chave: string; time: string; motivo: string; comentario: string; origem?: string }

const CHAVE = /^[A-Z][A-Z0-9]{1,15}-\d{1,7}$/;
const normal = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const enc = (d: DepsEncaminhar) => d.mapa.encaminhar ?? (() => { throw new PropostaInvalida("este pacote não declara encaminhamento (chamados.encaminhar)"); })();
const api = (d: DepsEncaminhar) => d.api ?? jiraApi(d.mapa);

export function lerTimes(mapa: MapaChamados, pasta: string): Times {
  const e = mapa.encaminhar;
  if (!e) return { proprio: null, destinos: [] };
  const t: any = parseYaml(readFileSync(join(pasta, e.times), "utf8")) ?? {};
  const time = (x: any): Time => ({ id: String(x?.id ?? ""), nome: String(x?.nome ?? "") });
  return { proprio: t.proprio ? time(t.proprio) : null, destinos: (Array.isArray(t.destinos) ? t.destinos : []).map(time).filter((x: Time) => x.id && x.nome) };
}

/** UUID ou nome (sem acento nem caixa). O próprio time não é destino. */
export function acharTime(times: Times, entrada: string): Time {
  const e = normal(String(entrada ?? ""));
  if (!e) throw new PropostaInvalida("informe o time de destino");
  if (times.proprio && (e === normal(times.proprio.id) || e === normal(times.proprio.nome))) {
    throw new PropostaInvalida(`o dono é o próprio time (${times.proprio.nome}): isso não é encaminhamento, o chamado fica no seu board`);
  }
  const t = times.destinos.find((x) => normal(x.id) === e || normal(x.nome) === e);
  if (!t) throw new PropostaInvalida(`time desconhecido: ${entrada}. Times válidos: ${times.destinos.map((x) => x.nome).join(", ")}`);
  return t;
}

export function validarProposta(mapa: MapaChamados, times: Times, p: Partial<Proposta>) {
  const chave = String(p.chave ?? "").trim().toUpperCase();
  if (!CHAVE.test(chave) || !mapa.prefixos.includes(chave.split("-")[0])) throw new PropostaInvalida(`chave de chamado inválida (o pacote aceita ${mapa.prefixos.join(", ")})`);
  const time = acharTime(times, String(p.time ?? ""));
  const motivo = String(p.motivo ?? "").trim();
  const comentario = String(p.comentario ?? "").trim();
  if (motivo.length < 15) throw new PropostaInvalida("explique a causa medida no motivo (pelo menos uma frase)");
  if (motivo.length > 3000) throw new PropostaInvalida("motivo longo demais (máx. 3000 caracteres)");
  if (comentario.length < 15 || comentario.length > 1200) throw new PropostaInvalida("o comentário curto precisa ter de 15 a 1200 caracteres (2 a 5 linhas)");
  const origem = String(p.origem ?? "agente").trim().slice(0, 200) || "agente";
  return { chave, time, motivo, comentario, origem };
}

async function lerChamado(d: DepsEncaminhar, chave: string) {
  const e = enc(d);
  const i = await api(d)("GET", `/rest/api/2/issue/${chave}?fields=summary,assignee,status,labels,${e.campo_time}`);
  if (!i) throw new PropostaInvalida(`o ${chave} não existe`);
  const f = i.fields ?? {};
  return {
    resumo: String(f.summary ?? ""), dono: f.assignee?.accountId ?? null, donoNome: f.assignee?.displayName ?? null,
    status: f.status?.name ?? null, categoria: f.status?.statusCategory?.key ?? null,
    time: f[e.campo_time]?.name ?? null, timeId: f[e.campo_time]?.id ?? null, labels: (f.labels ?? []) as string[],
  };
}
const meuId = async (d: DepsEncaminhar) => String((await api(d)("GET", "/rest/api/3/myself"))?.accountId ?? "");

export async function propor(d: DepsEncaminhar, p: Partial<Proposta>) {
  const v = validarProposta(d.mapa, lerTimes(d.mapa, d.pasta), p);
  const c = await lerChamado(d, v.chave);
  if (!c.dono || c.dono !== await meuId(d)) throw new PropostaInvalida(`o ${v.chave} não está em nome do operador (responsável: ${c.donoNome ?? "ninguém"})`);
  if (c.categoria === "done") throw new PropostaInvalida(`o ${v.chave} já está concluído (${c.status})`);
  if (c.timeId === v.time.id) throw new PropostaInvalida(`o ${v.chave} já está com ${v.time.nome}`);
  const re = enc(d).host_no_titulo ? new RegExp(enc(d).host_no_titulo!, "i") : null;
  const host = re ? (re.exec(c.resumo)?.[1] ?? re.exec(c.resumo)?.[0] ?? null) : null;
  try {
    const [r] = await d.q<any>(
      `INSERT INTO atlas.encaminhamentos (chave, resumo, host, time_atual, time_id, time_nome, motivo, comentario, origem)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [v.chave, c.resumo, host, c.time, v.time.id, v.time.nome, v.motivo, v.comentario, v.origem]);
    return { id: Number(r.id), chave: v.chave, time: v.time.nome };
  } catch (e: any) {
    if (e.code === "23505") throw new PropostaInvalida(`já existe um encaminhamento aberto para o ${v.chave}; veja na tela Encaminhamentos`);
    throw e;
  }
}

/** Texto → wiki markup (API v2): um parágrafo por linha; @Nome resolvido vira [~accountid:...] em fronteira de palavra. Pura. */
export function textoParaWiki(texto: string, resolvidas: Map<string, string>): string {
  let t = texto.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean).join("\n\n");
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const nome of [...resolvidas.keys()].sort((a, b) => b.length - a.length)) {
    t = t.replace(new RegExp(`@${esc(nome)}(?![\\wÀ-ÿ])`, "g"), () => `[~accountid:${resolvidas.get(nome)}]`);
  }
  return t;
}

/** Menções pela busca de usuários da API, só com certeza (como o comentário do 3A). */
async function mencoesPelaApi(d: DepsEncaminhar, texto: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const nome of mencoes(texto).slice(0, 10)) {
    const partes = nome.split(" ");
    for (let n = partes.length; n >= Math.min(2, partes.length); n--) {
      const tentativa = partes.slice(0, n).join(" ");
      const us: any[] = (await api(d)("GET", `/rest/api/3/user/search?query=${encodeURIComponent(tentativa)}&maxResults=5`)) ?? [];
      const humanos = us.filter((u) => u.accountType === "atlassian" && typeof u.accountId === "string");
      const alvo = tentativa.toLowerCase();
      const iguais = humanos.filter((u) => String(u.displayName).toLowerCase() === alvo);
      const cand = iguais.length ? iguais : n >= 2 ? humanos.filter((u) => String(u.displayName).toLowerCase().startsWith(alvo + " ")) : [];
      if (cand.length === 1) { out.set(tentativa, cand[0].accountId); break; }
      if (cand.length > 1) break;
    }
  }
  return out;
}

const transicao = (ts: any[], re: string) => ts.find((t) => new RegExp(re, "i").test(String(t.name)))?.id as string | undefined;

/** Executa um encaminhamento aprovado (só pela rota de aprovação). */
export async function executar(d: DepsEncaminhar, id: number, ajuste: { time?: string; comentario?: string } = {}) {
  const [e] = await d.q<any>(`UPDATE atlas.encaminhamentos SET status='executando', decidido_em=now()
                             WHERE id=$1 AND status IN ('pendente','erro') RETURNING *`, [id]);
  if (!e) throw new PropostaInvalida("encaminhamento não existe ou já foi decidido");
  const passos: string[] = [];
  try {
    const m = enc(d);
    let time: Time = { id: e.time_id, nome: e.time_nome };
    if (ajuste.time && ajuste.time !== e.time_id) time = acharTime(lerTimes(d.mapa, d.pasta), ajuste.time);
    const comentario = (ajuste.comentario?.trim() || e.comentario || "").trim();
    if (comentario.length < 15 || comentario.length > 1200) throw new Error("o comentário precisa ter de 15 a 1200 caracteres; o sistema não transfere sem ele");
    const c = await lerChamado(d, e.chave);
    if (!c.dono || c.dono !== await meuId(d)) throw new Error(`o ${e.chave} não está mais em seu nome (responsável: ${c.donoNome ?? "ninguém"}); nada foi feito`);
    if (c.categoria === "done") throw new Error(`o ${e.chave} já foi concluído (${c.status}); nada foi feito`);

    // Re-aprovação depois de um erro: se o chamado já está com o time de destino, não transfere nem comenta de novo.
    const jaTransferido = c.timeId === time.id;
    if (jaTransferido) passos.push(`já estava com ${time.nome} (transferência de uma tentativa anterior); sem nova transição nem comentário`);
    const caminho = `/rest/api/2/issue/${e.chave}/transitions`;
    if (!jaTransferido) {
    let ts = (await api(d)("GET", caminho))?.transitions ?? [];
    let transferir = transicao(ts, m.transicao);
    if (!transferir) {
      const entrar = transicao(ts, m.entrar);
      if (!entrar) throw new Error(`o ${e.chave} (${c.status}) não tem a transição de transferir nem como entrar em atendimento`);
      await api(d)("POST", caminho, { transition: { id: entrar } });
      passos.push(`entrou em atendimento (transição ${entrar})`);
      ts = (await api(d)("GET", caminho))?.transitions ?? [];
      transferir = transicao(ts, m.transicao);
      if (!transferir) throw new Error(`mesmo em atendimento, o ${e.chave} não oferece a transição de transferir`);
    }
    const corpo = textoParaWiki(comentario, await mencoesPelaApi(d, comentario));
    await api(d)("POST", caminho, { transition: { id: transferir }, fields: { [m.campo_time]: time.id }, update: { comment: [{ add: { body: corpo } }] } });
    passos.push(`transferido para ${time.nome} com o comentário (transição ${transferir})`);
    }
    if (m.rotulo && !c.labels.includes(m.rotulo)) {
      await api(d)("PUT", `/rest/api/2/issue/${e.chave}`, { update: { labels: [{ add: m.rotulo }] } });
      passos.push(`rótulo ${m.rotulo} aplicado`);
    }
    const depois = await lerChamado(d, e.chave).catch(() => null);
    const resultado = { passos, depois: depois ? { status: depois.status, time: depois.time, responsavel: depois.donoNome } : null };
    await d.q(`UPDATE atlas.encaminhamentos SET status='encaminhado', time_id=$2, time_nome=$3, comentario=$4, resultado=$5 WHERE id=$1`,
      [id, time.id, time.nome, comentario, resultado]);
    const url = d.mapa.url.replace("{chave}", e.chave);
    await Promise.resolve(d.extras?.aoEncaminhar?.(e.chave, time.nome, e.motivo, e.host ?? null, comentario, url)).catch(() => {});
    return { id, status: "encaminhado", ...resultado };
  } catch (err: any) {
    const resultado = { passos, erro: String(err?.message ?? err) };
    await d.q(`UPDATE atlas.encaminhamentos SET status='erro', resultado=$2 WHERE id=$1`, [id, resultado]);
    return { id, status: "erro", ...resultado };
  }
}

export async function recusar(d: Pick<DepsEncaminhar, "q">, id: number, observacao: string) {
  const [e] = await d.q<any>(`UPDATE atlas.encaminhamentos SET status='recusado', decidido_em=now(), observacao=$2
                             WHERE id=$1 AND (status IN ('pendente','erro') OR (status='executando' AND decidido_em < now() - interval '10 minutes')) RETURNING id`, [id, observacao.trim().slice(0, 1000) || null]);
  if (!e) throw new PropostaInvalida("encaminhamento não existe ou já foi decidido");
  return { id, status: "recusado" };
}
