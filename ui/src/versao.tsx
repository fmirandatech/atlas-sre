/**
 * New version of Atlas: the band at the top, the line in the bell, the panel in the settings and the progress
 * window share one state. Only behind the entrada and only for the administrator; for anyone else nothing is
 * shown. The screen only asks: the update is done by a service of its own, which outlives the restart.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BASE } from "./api.ts";
import { Painel, COR, Copiar, Md, desde } from "./pecas.tsx";
import { t } from "./vocabulario.ts";
import { emAndamento, passosDe, podeCancelar, recente, respostaDaBusca, situacaoNoMenu, type Fase, type Fim } from "./versao-logica.ts";

export interface Andamento { fase: Fase; de: string; para: string; quem: string; inicio: string; atualizado: string; erro: string | null; backup: string | null; missoes?: number }
export interface Versao {
  atual: string; ligada: boolean; canal: "estavel" | "beta"; verificado_em: string | null; erro: string | null;
  nova: { versao: string; publicada_em: string | null; resumo: string; endereco: string; assinada: boolean } | null;
  historico: { versao: string; publicada_em: string | null; resumo: string }[];
  andamento: Andamento | null;
  avisar: boolean; comando: string;
}
const ROTA_DA_VERSAO = "#configuracao?aba=atlas";
const ABRIR = "atlas:abrir-versao";
/** Goes to the version panel. The settings also hear the event: with them open on another tab the address is already this one, and nothing would happen. */
export function abrirVersao(): void { location.hash = ROTA_DA_VERSAO; dispatchEvent(new Event(ABRIR)); }
export const ouvirAbrirVersao = (f: () => void) => { addEventListener(ABRIR, f); return () => removeEventListener(ABRIR, f); };

let estado: Versao | null = null, semAcesso = false, janela = false;
/** The version that served this page: another one on the server means that the page is old. */
let daPagina: string | null = null;
const ouvintes = new Set<() => void>();
const avisarTodos = () => { for (const f of ouvintes) f(); };
const publicar = (v: Versao) => { estado = v; avisarTodos(); };
const abrirJanela = (sim: boolean) => { janela = sim; avisarTodos(); };
const ouvir = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

async function ler(): Promise<void> {
  if (!BASE || semAcesso) return;
  const r = await fetch("/entrada/atualizacao").catch(() => null);
  if (r?.status === 403 || r?.status === 404) { semAcesso = true; return; }
  if (!r?.ok) return;
  const primeira = !estado, v: Versao = await r.json();
  // The page was opened with an update under way: show it, unless it is only waiting.
  if (primeira && v.andamento && emAndamento(v.andamento.fase) && v.andamento.fase !== "esperando") janela = true;
  daPagina ??= v.atual;
  publicar(v);
}
async function pedir(rota: "procurar" | "depois" | "config" | "instalar" | "cancelar", corpo: object = {}): Promise<void> {
  const r = await fetch(`/entrada/atualizacao/${rota}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? `erro ${r.status}`);
  publicar(j);
}

const instalar = async (versao: string, quando: "agora" | "sem-missoes") => { await pedir("instalar", { versao, quando }); abrirJanela(true); };

export const useVersao = () => useSyncExternalStore(ouvir, () => estado);
/** Reads now and every 15 minutes. Once, in the shell. */
export function useAcompanharVersao(): void {
  useEffect(() => { void ler(); const i = setInterval(() => void ler(), 15 * 60_000); return () => clearInterval(i); }, []);
}

export function FaixaDaVersao() {
  const v = useVersao();
  const [erro, setErro] = useState("");
  if (v?.andamento && emAndamento(v.andamento.fase)) return (
    <div className="aviso faixa-versao" role="status">
      <span className="faixa-versao-texto">{t("versao.janela.titulo", { versao: v.andamento.para })}: {t(`versao.passo.${v.andamento.fase as Exclude<Fase, Fim>}`)}</span>
      <button className="pilula contorno" onClick={() => abrirJanela(true)}>{t("versao.acompanhar")}</button>
    </div>
  );
  if (v && daPagina && v.atual !== daPagina) return (
    <div className="aviso faixa-versao" role="status">
      <span className="faixa-versao-texto">{t("versao.pagina-antiga", { versao: v.atual })}</span>
      <button className="pilula" style={{ ["--cor" as any]: COR.saude }} onClick={() => location.reload()}>{t("versao.recarregar")}</button>
    </div>
  );
  if (!v?.avisar || !v.nova) return null;
  const versao = v.nova.versao;
  return (
    <div className="aviso faixa-versao" role="status">
      <span className="faixa-versao-texto">{t("versao.disponivel", { versao })}{erro && ` ${erro}`}</span>
      {v.nova.assinada && <button className="pilula" style={{ ["--cor" as any]: COR.saude }} title={t("versao.instalar.explica")} onClick={() => { setErro(""); instalar(versao, "agora").catch((e) => setErro(e.message)); }}>{t("versao.instalar")}</button>}
      <button className="pilula contorno" onClick={abrirVersao}>{t("versao.ver")}</button>
      <button className="pilula contorno" title={t("versao.depois.explica")} onClick={() => { setErro(""); pedir("depois", { versao }).catch((e) => setErro(e.message)); }}>{t("versao.depois")}</button>
    </div>
  );
}

/** The installed version at the end of the menu: the short way to the panel. */
export function VersaoNoMenu({ aoAbrir }: { aoAbrir?: () => void }) {
  const v = useVersao();
  if (!v) return null;
  const s = situacaoNoMenu(v);
  return (
    <button className={`versao-menu ${s}`} title={t("versao.menu.explica")} onClick={() => { abrirVersao(); aoAbrir?.(); }}>
      <span>{t("versao.menu", { versao: v.atual })}</span>
      {s !== "em-dia" && <strong>{t(`versao.menu.${s}`, { versao: v.nova?.versao ?? "" })}</strong>}
    </button>
  );
}

/** The progress, over any screen. Atlas goes away for a moment in the middle: it keeps asking until it is back. */
export function JanelaDaAtualizacao() {
  const v = useVersao(), aberta = useSyncExternalStore(ouvir, () => janela);
  const a = v?.andamento ?? null, correndo = !!a && emAndamento(a.fase);
  const [fora, setFora] = useState(false), [erro, setErro] = useState(""), caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!correndo) return;
    let vivo = true, relogio = 0;
    const olhar = async () => {
      const j = await fetch("/entrada/atualizacao/andamento").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!vivo) return;
      setFora(!j);
      if (j?.andamento && estado) {
        // The new version is in place: load its screen. With the window hidden, the person may be writing
        // somewhere else: the band offers to reload instead.
        if (j.andamento.fase === "pronto" && !janela) { await ler(); return; }
        if (j.andamento.fase === "pronto") { location.hash = ROTA_DA_VERSAO; location.reload(); return; }
        publicar({ ...estado, andamento: j.andamento });
      }
      relogio = window.setTimeout(olhar, 1000);
    };
    relogio = window.setTimeout(olhar, 500);
    return () => { vivo = false; clearTimeout(relogio); };
  }, [correndo]);
  useEffect(() => { if (aberta) caixa.current?.focus(); setErro(""); }, [aberta]);
  if (!aberta || !v || !a) return null;
  const tentar = (f: () => Promise<void>) => { setErro(""); f().catch((e) => setErro(e.message)); };
  const comMissoes = a.fase === "falhou" && !!a.erro && /em andamento, e a atualiza/.test(a.erro) && v.nova?.versao === a.para;
  return (
    <div className="modal-fundo" role="dialog" aria-modal="true" aria-label={t("versao.janela.titulo", { versao: a.para })}>
      <div className="modal versao-janela" ref={caixa} tabIndex={-1}>
        <h3>{correndo ? t("versao.janela.titulo", { versao: a.para }) : t(`versao.fim.${a.fase as Fim}`, { de: a.de, para: a.para })}</h3>
        {correndo && a.fase !== "voltando" && <ol className="versao-passos">
          {passosDe(a.fase).map((p) => <li key={p.id} className={p.situacao} aria-current={p.situacao === "agora" ? "step" : undefined}>{t(`versao.passo.${p.id}`)}{p.id === "esperando" && a.missoes ? ` (${a.missoes})` : ""}</li>)}
        </ol>}
        {a.fase === "voltando" && <p>{t("versao.passo.voltando")}</p>}
        <p className="fraco" role="status">{!correndo ? "" : fora ? t("versao.janela.fora") : podeCancelar(a.fase) ? t("versao.janela.no-ar") : t("versao.janela.trocando")}</p>
        {!correndo && a.erro && <div className="aviso erro versao-motivo">{a.erro}</div>}
        {!correndo && a.backup && <p className="pequeno">{t("versao.backup")} <code>{a.backup}</code></p>}
        {erro && <div className="aviso erro">{erro}</div>}
        <div className="botoes">
          {comMissoes && <button className="pilula" style={{ ["--cor" as any]: COR.saude }} onClick={() => tentar(() => instalar(a.para, "sem-missoes"))}>{t("versao.instalar.sem-missoes")}</button>}
          {correndo && podeCancelar(a.fase) && <button className="pilula contorno" onClick={() => tentar(() => pedir("cancelar"))}>{t("versao.cancelar")}</button>}
          <button className="pilula contorno" onClick={() => { abrirJanela(false); void ler(); }}>{correndo ? t("versao.janela.esconder") : t("versao.janela.fechar")}</button>
        </div>
      </div>
    </div>
  );
}

export function PainelDaVersao() {
  const v = useVersao(), a = v?.andamento, correndo = !!a && emAndamento(a.fase);
  const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState(""), [procurou, setProcurou] = useState(false);
  if (!v) return null;
  const resposta = procurou && respostaDaBusca(v);
  const fazer = async (rota: "procurar" | "config" | "instalar", corpo?: object) => {
    setOcupado(true); setErro(""); setProcurou(false);
    try { await pedir(rota, corpo); if (rota === "instalar") abrirJanela(true); if (rota === "procurar") setProcurou(true); } catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
  };
  return (
    <Painel titulo={t("versao.titulo")} cor={COR.saude} classe="c12"
      acoes={<button className="pilula contorno" disabled={ocupado} onClick={() => void fazer("procurar")}>{ocupado ? t("versao.procurando") : t("versao.procurar")}</button>}>
      {/* The answer sits next to the button. The time is when GitHub really answered: a second click within a minute does not ask again. */}
      <div role="status">
        {(erro || v.erro) && <div className="aviso erro">{erro || t("versao.falhou", { erro: v.erro! })}</div>}
        {resposta && resposta !== "falhou" && <div className="aviso versao-pronta versao-resposta">{t(`versao.busca.${resposta}`, { hora: new Date(v.verificado_em ?? Date.now()).toLocaleTimeString("pt-BR"), versao: v.nova?.versao ?? v.atual })}</div>}
      </div>
      {a?.fase === "pronto" && a.para === v.atual && recente(a.atualizado) && <div className="aviso versao-pronta" role="status">{t("versao.fim.pronto", { de: a.de, para: a.para })}. {a.backup && <>{t("versao.backup")} <code>{a.backup}</code></>}</div>}
      {a && ["voltou", "falhou", "ajuda"].includes(a.fase) && recente(a.atualizado) && <div className="aviso erro versao-motivo">{t(`versao.fim.${a.fase as Fim}`, { de: a.de, para: a.para })}: {a.erro}</div>}
      <p>{t("versao.atual", { versao: v.atual })} {!v.nova && v.verificado_em && t("versao.em-dia")}</p>
      {v.nova && <>
        <h4 className="cfg-sub-titulo">{t("versao.disponivel", { versao: v.nova.versao })}{v.nova.publicada_em && <span className="fraco pequeno"> · {t("versao.publicada", { quando: desde(v.nova.publicada_em) })}</span>}</h4>
        {v.nova.resumo && <div className="versao-resumo"><Md texto={v.nova.resumo} /></div>}
        <p><a href={v.nova.endereco} target="_blank" rel="noreferrer">{t("versao.github")}</a></p>
        {v.nova.assinada ? <>
          <p>{t("versao.instalar.explica")}</p>
          <div className="botoes">
            <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={ocupado || correndo} onClick={() => void fazer("instalar", { versao: v.nova!.versao, quando: "agora" })}>{t("versao.instalar")}</button>
            <button className="pilula contorno" disabled={ocupado || correndo} onClick={() => void fazer("instalar", { versao: v.nova!.versao, quando: "sem-missoes" })}>{t("versao.instalar.sem-missoes")}</button>
          </div>
        </> : <p>{t("versao.sem-assinatura")}</p>}
        <details className="versao-terminal"><summary>{t("versao.pelo-terminal")}</summary>
          <p>{t("versao.como")}</p>
          <div className="versao-comando"><code>{v.comando}</code><Copiar texto={v.comando} /></div>
        </details>
      </>}
      {v.historico.length > 0 && <details className="versao-terminal" open={!v.nova}><summary>{t("versao.novidades")}</summary>
        <div className="versao-resumo">{v.historico.map((h) => <section key={h.versao}>
          <h4 className="cfg-sub-titulo">{h.versao}{h.publicada_em && <span className="fraco pequeno"> · {t("versao.publicada", { quando: desde(h.publicada_em) })}</span>}</h4>
          <Md texto={h.resumo || t("versao.sem-resumo")} />
        </section>)}</div>
      </details>}
      <div className="formulario">
        <label className="campo">{t("versao.canal")}
          <select value={v.canal} disabled={ocupado} onChange={(e) => void fazer("config", { canal: e.target.value })}>
            <option value="estavel">{t("versao.canal.estavel")}</option><option value="beta">{t("versao.canal.beta")}</option>
          </select>
        </label>
      </div>
      <label className="linha-check"><input type="checkbox" checked={v.ligada} disabled={ocupado} onChange={(e) => void fazer("config", { ligada: e.target.checked })} /> {t("versao.ligada")}</label>
      <p className="fraco pequeno">{t("versao.privacidade")} {v.verificado_em ? t("versao.verificado", { quando: desde(v.verificado_em) }) : t("versao.nunca")}</p>
    </Painel>
  );
}
