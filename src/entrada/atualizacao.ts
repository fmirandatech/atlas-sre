/**
 * New versions of Atlas: asks GitHub for the published releases once a day and keeps the answer, so that
 * the screen can say there is something new. It only announces: nothing here downloads or changes code.
 * The request carries nothing about this installation, and the administrator can turn it off.
 */
import type { Q } from "./contas.ts";
import { canalPadrao, lerReleases, novaVersao, resumoEmPortugues, type Canal, type Release } from "./versoes.ts";

const REPOSITORIO = "fmirandatech/atlas-sre";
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
  nova: { versao: string; publicada_em: string | null; resumo: string; endereco: string } | null;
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
}

/** The published releases, straight from GitHub's public API, without credentials. */
export async function buscarNoGitHub(): Promise<Release[]> {
  let r: Response;
  try {
    r = await fetch(`https://api.github.com/repos/${REPOSITORIO}/releases?per_page=30`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "atlas-sre" }, redirect: "error", signal: AbortSignal.timeout(15_000),
    });
  } catch { throw new Error("não consegui falar com o GitHub; confira a internet desta máquina"); }
  if (!r.ok) throw new Error(r.status === 403 || r.status === 429 ? "o GitHub pediu para esperar antes de responder de novo" : `o GitHub respondeu com o erro ${r.status}`);
  const corpo = await r.json().catch(() => null);
  if (!Array.isArray(corpo)) throw new Error("não entendi a resposta do GitHub");
  return lerReleases(corpo);
}

export function criarAtualizacao(d: { versao: string; raiz: string; guarda: GuardaDaAtualizacao; buscar?: () => Promise<Release[]>; agora?: () => number }): Atualizacao {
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

  return {
    async ver(conta) {
      const [e, adiada] = await Promise.all([d.guarda.ler(), d.guarda.adiada(conta)]);
      const { canal, nova } = oferta(e);
      const calada = !!nova && adiada?.versao === nova.versao && Date.parse(adiada.ate) > agora();
      return {
        atual: d.versao, ligada: e.ligada, canal, verificado_em: e.verificado_em, erro: e.erro,
        nova: nova && { versao: nova.versao, publicada_em: nova.publicada_em, resumo: resumoEmPortugues(nova.texto), endereco: `https://github.com/${REPOSITORIO}/releases/tag/v${nova.versao}` },
        avisar: e.ligada && !!nova && !calada,
        comando: `cd '${d.raiz.replaceAll("'", "'\\''")}' && git pull && ./instalar.sh`,
      };
    },
    /** Called now and then: asks when the last answer is a day old, and waits an hour after a failure. */
    async rodada() {
      const e = await d.guarda.ler();
      if (e.ligada && idade(e.verificado_em) >= DIA && idade(e.tentado_em) >= HORA) await pedir();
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
