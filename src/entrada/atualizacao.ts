/**
 * New versions of Atlas: asks GitHub for the published releases once a day and keeps the answer, so that
 * the screen can say there is something new. Nothing here downloads or changes code: when an administrator
 * asks for the update, it only leaves the request for the atlas-atualizar service (src/atualizar).
 * The request carries nothing about this installation, and the administrator can turn it off.
 */
import type { Q } from "./contas.ts";
import type { Pedido } from "../atualizar/regras.ts";
import type { Estado } from "../atualizar/troca.ts";
import { canalPadrao, compararVersoes, lerReleases, novaVersao, resumoEmPortugues, type Canal, type Release } from "./versoes.ts";
import { API_DE_VERSOES, PAGINA } from "../atualizar/origem.ts";

const DIA = 24 * 3600_000, HORA = 3600_000, MINUTO = 60_000;

export interface EstadoDaBusca { ligada: boolean; canal: Canal | null; verificado_em: string | null; tentado_em: string | null; erro: string | null; releases: Release[] }
export interface GuardaDaAtualizacao {
  ler(): Promise<EstadoDaBusca>;
  gravar(m: Partial<EstadoDaBusca>): Promise<void>;
  adiada(conta: string): Promise<{ versao: string; ate: string } | null>;
  adiar(conta: string, versao: string, ate: string): Promise<void>;
}
export interface VisaoDaAtualizacao {
  atual: string; ligada: boolean; canal: Canal; verificado_em: string | null; erro: string | null;
  nova: { versao: string; publicada_em: string | null; resumo: string; endereco: string; /** Signed: it can be installed from here. */ assinada: boolean } | null;
  /** The installed version and the ones before it, newest first. */
  historico: { versao: string; publicada_em: string | null; resumo: string }[];
  andamento: Estado | null;
  /** Show the notice to this account now: on, something new, and not postponed. */
  avisar: boolean;
  /** How to update from a terminal. */
  comando: string;
}
export interface Atualizacao {
  ver(conta: string): Promise<VisaoDaAtualizacao>;
  rodada(): Promise<void>;
  procurar(): Promise<void>;
  adiar(conta: string, versao: string): Promise<void>;
  configurar(m: { ligada?: boolean; canal?: Canal }): Promise<void>;
  instalar(conta: string, versao: string, quando: Pedido["quando"]): Promise<void>;
  cancelar(): Promise<void>;
  andamento(): Promise<Estado | null>;
}
/** The atlas-atualizar service. */
export interface ServicoDeAtualizacao { andamento(): Promise<Estado | null>; pedir(p: Pedido): Promise<void>; cancelar(): Promise<void> }

/** The published releases, straight from GitHub's public API, without credentials. */
export async function buscarNoGitHub(): Promise<Release[]> {
  let r: Response;
  try {
    r = await fetch(API_DE_VERSOES, {
      headers: { accept: "application/vnd.github+json", "user-agent": "atlas-sre" }, redirect: "error", signal: AbortSignal.timeout(15_000),
    });
  } catch { throw new Error("não consegui falar com o GitHub; confira a internet desta máquina"); }
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? "o GitHub pediu para esperar antes de responder de novo" : `o GitHub respondeu com o erro ${r.status}`);
  const corpo = await r.json().catch(() => null);
  if (!Array.isArray(corpo)) throw new Error("não entendi a resposta do GitHub");
  return lerReleases(corpo);
}

export function criarAtualizacao(d: { versao: string; raiz: string; guarda: GuardaDaAtualizacao; servico: ServicoDeAtualizacao; buscar?: () => Promise<Release[]>; agora?: () => number }): Atualizacao {
  const agora = d.agora ?? Date.now, buscar = d.buscar ?? buscarNoGitHub;
  const idade = (quando: string | null) => (quando ? agora() - Date.parse(quando) : Infinity);
  let andando: Promise<void> | null = null;

  const pedir = () => (andando ??= (async () => {
    const quando = new Date(agora()).toISOString();
    try { await d.guarda.gravar({ releases: await buscar(), verificado_em: quando, tentado_em: quando, erro: null }); }
    catch (e: any) { await d.guarda.gravar({ tentado_em: quando, erro: String(e?.message ?? e).slice(0, 300) }); }
  })().finally(() => { andando = null; }));

  const oferta = (e: EstadoDaBusca) => {
    const canal = e.canal ?? canalPadrao(d.versao);
    return { canal, nova: novaVersao(e.releases, d.versao, canal) };
  };

  const semAssinatura = (e: EstadoDaBusca) => { const { nova } = oferta(e); return !!nova && !nova.assinada; };

  return {
    async ver(conta) {
      const [e, adiada, andamento] = await Promise.all([d.guarda.ler(), d.guarda.adiada(conta), d.servico.andamento()]);
      const { canal, nova } = oferta(e);
      const calada = !!nova && adiada?.versao === nova.versao && Date.parse(adiada.ate) > agora();
      return {
        atual: d.versao, ligada: e.ligada, canal, verificado_em: e.verificado_em, erro: e.erro,
        nova: nova && { versao: nova.versao, publicada_em: nova.publicada_em, resumo: resumoEmPortugues(nova.texto), endereco: `${PAGINA}/releases/tag/v${nova.versao}`, assinada: nova.assinada === true },
        historico: e.releases.filter((r) => { try { return compararVersoes(r.versao, d.versao) <= 0; } catch { return false; } }).sort((a, b) => compararVersoes(b.versao, a.versao))
          .slice(0, 10).map((r) => ({ versao: r.versao, publicada_em: r.publicada_em, resumo: resumoEmPortugues(r.texto) })),
        andamento,
        avisar: e.ligada && !!nova && !calada,
        comando: `cd '${d.raiz.replaceAll("'", "'\\''")}' && git pull && ./instalar.sh`,
      };
    },
    /** Called now and then: asks when the last answer is a day old (an hour, if the new version was not signed yet), and waits an hour after a failure. */
    async rodada() {
      const e = await d.guarda.ler();
      if (e.ligada && idade(e.verificado_em) >= (semAssinatura(e) ? HORA : DIA) && idade(e.tentado_em) >= HORA) await pedir();
    },
    /** The person asked. At most once a minute. */
    async procurar() {
      if (andando) return andando;
      if (idade((await d.guarda.ler()).tentado_em) >= MINUTO) await pedir();
    },
    async adiar(conta, versao) {
      if (oferta(await d.guarda.ler()).nova?.versao !== versao) throw new Error("essa não é a versão oferecida agora; recarregue a página");
      await d.guarda.adiar(conta, versao, new Date(agora() + DIA).toISOString());
    },
    andamento: () => d.servico.andamento(),
    async instalar(conta, versao, quando) {
      const { nova } = oferta(await d.guarda.ler());
      if (nova?.versao !== versao) throw new Error("essa não é a versão oferecida agora; recarregue a página");
      if (!nova.assinada) throw new Error("essa versão ainda não foi assinada; procure de novo mais tarde ou atualize pelo terminal");
      if (quando !== "agora" && quando !== "sem-missoes") throw new Error("diga quando atualizar: agora ou quando as missões terminarem");
      await d.servico.pedir({ para: versao, quando, quem: conta });
    },
    async cancelar() {
      const e = await d.servico.andamento();
      if (!e || !["conferindo", "baixando", "preparando", "esperando"].includes(e.fase)) throw new Error("não dá mais para cancelar: a troca já começou ou a atualização terminou");
      await d.servico.cancelar();
    },
    async configurar(m) {
      if (m.ligada !== undefined && typeof m.ligada !== "boolean") throw new Error("ligada tem de ser verdadeiro ou falso");
      if (m.canal !== undefined && m.canal !== "estavel" && m.canal !== "beta") throw new Error("canal desconhecido: use estavel ou beta");
      await d.guarda.gravar({ ...(m.ligada !== undefined ? { ligada: m.ligada } : {}), ...(m.canal !== undefined ? { canal: m.canal } : {}) });
    },
  };
}

const COLUNAS = ["ligada", "canal", "verificado_em", "tentado_em", "erro", "releases"] as const;
const iso = (v: Date | string | null) => (v === null ? null : new Date(v).toISOString());

/** The state in the entrada's own database: one row for the installation, and one per account that postponed. */
export function guardaDoBanco(q: Q): GuardaDaAtualizacao {
  return {
    async ler() {
      const [l] = await q(`SELECT ligada, canal, verificado_em, tentado_em, erro, releases FROM entrada.atualizacao`);
      return l ? { ...l, verificado_em: iso(l.verificado_em), tentado_em: iso(l.tentado_em) } : { ligada: true, canal: null, verificado_em: null, tentado_em: null, erro: null, releases: [] };
    },
    async gravar(m) {
      const cs = COLUNAS.filter((c) => m[c] !== undefined);
      if (!cs.length) return;
      const vs = cs.map((c) => (c === "releases" ? JSON.stringify(m[c]) : m[c]));
      await q(`INSERT INTO entrada.atualizacao (${cs.join(", ")}) VALUES (${cs.map((_, i) => `$${i + 1}`).join(", ")})
               ON CONFLICT (unica) DO UPDATE SET ${cs.map((c) => `${c} = EXCLUDED.${c}`).join(", ")}`, vs);
    },
    async adiada(conta) {
      const [l] = await q(`SELECT versao, ate FROM entrada.atualizacao_adiada WHERE conta = $1`, [conta]);
      return l ? { versao: l.versao, ate: iso(l.ate)! } : null;
    },
    async adiar(conta, versao, ate) {
      await q(`INSERT INTO entrada.atualizacao_adiada (conta, versao, ate) VALUES ($1, $2, $3)
               ON CONFLICT (conta) DO UPDATE SET versao = EXCLUDED.versao, ate = EXCLUDED.ate`, [conta, versao, ate]);
    },
  };
}
