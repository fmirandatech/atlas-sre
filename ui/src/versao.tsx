/**
 * New version of Atlas: the band at the top, the line in the bell and the panel in the settings share one state.
 * Only behind the entrada and only for the administrator; for anyone else nothing is shown. The screen only
 * announces: the update itself is still a command in the terminal.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { BASE } from "./api.ts";
import { Painel, COR, Copiar, Md, desde } from "./pecas.tsx";
import { t } from "./vocabulario.ts";

export interface Versao {
  atual: string; ligada: boolean; canal: "estavel" | "beta"; verificado_em: string | null; erro: string | null;
  nova: { versao: string; publicada_em: string | null; resumo: string; endereco: string } | null;
  avisar: boolean; comando: string;
}
export const ROTA_DA_VERSAO = "#configuracao?aba=atlas";

let estado: Versao | null = null, semAcesso = false;
const ouvintes = new Set<() => void>();
const publicar = (v: Versao) => { estado = v; for (const f of ouvintes) f(); };
const ouvir = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

async function ler(): Promise<void> {
  if (!BASE || semAcesso) return;
  const r = await fetch("/entrada/atualizacao").catch(() => null);
  if (r?.status === 403 || r?.status === 404) { semAcesso = true; return; }
  if (r?.ok) publicar(await r.json());
}
async function pedir(rota: "procurar" | "depois" | "config", corpo: object = {}): Promise<void> {
  const r = await fetch(`/entrada/atualizacao/${rota}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? `erro ${r.status}`);
  publicar(j);
}

export const useVersao = () => useSyncExternalStore(ouvir, () => estado);
/** Reads now and every 15 minutes. Once, in the shell. */
export function useAcompanharVersao(): void {
  useEffect(() => { void ler(); const i = setInterval(() => void ler(), 15 * 60_000); return () => clearInterval(i); }, []);
}

export function FaixaDaVersao() {
  const v = useVersao();
  const [erro, setErro] = useState("");
  if (!v?.avisar || !v.nova) return null;
  const versao = v.nova.versao;
  return (
    <div className="aviso faixa-versao" role="status">
      <span className="faixa-versao-texto">{t("versao.disponivel", { versao })}{erro && ` ${erro}`}</span>
      <a className="pilula contorno" href={ROTA_DA_VERSAO}>{t("versao.ver")}</a>
      <button className="pilula contorno" title={t("versao.depois.explica")} onClick={() => { setErro(""); pedir("depois", { versao }).catch((e) => setErro(e.message)); }}>{t("versao.depois")}</button>
    </div>
  );
}

export function PainelDaVersao() {
  const v = useVersao();
  const [ocupado, setOcupado] = useState(false), [erro, setErro] = useState("");
  if (!v) return null;
  const fazer = async (rota: "procurar" | "config", corpo?: object) => {
    setOcupado(true); setErro("");
    try { await pedir(rota, corpo); } catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
  };
  return (
    <Painel titulo={t("versao.titulo")} cor={COR.saude} classe="c12"
      acoes={<button className="pilula contorno" disabled={ocupado} onClick={() => void fazer("procurar")}>{ocupado ? t("versao.procurando") : t("versao.procurar")}</button>}>
      <p>{t("versao.atual", { versao: v.atual })} {!v.nova && v.verificado_em && t("versao.em-dia")}</p>
      {v.nova && <>
        <h4 className="cfg-sub-titulo">{t("versao.disponivel", { versao: v.nova.versao })}{v.nova.publicada_em && <span className="fraco pequeno"> · {t("versao.publicada", { quando: desde(v.nova.publicada_em) })}</span>}</h4>
        {v.nova.resumo && <div className="versao-resumo"><Md texto={v.nova.resumo} /></div>}
        <p><a href={v.nova.endereco} target="_blank" rel="noreferrer">{t("versao.github")}</a></p>
        <p>{t("versao.como")}</p>
        <div className="versao-comando"><code>{v.comando}</code><Copiar texto={v.comando} /></div>
      </>}
      <div className="formulario">
        <label className="campo">{t("versao.canal")}
          <select value={v.canal} disabled={ocupado} onChange={(e) => void fazer("config", { canal: e.target.value })}>
            <option value="estavel">{t("versao.canal.estavel")}</option><option value="beta">{t("versao.canal.beta")}</option>
          </select>
        </label>
      </div>
      <label className="versao-ligada"><input type="checkbox" checked={v.ligada} disabled={ocupado} onChange={(e) => void fazer("config", { ligada: e.target.checked })} /> {t("versao.ligada")}</label>
      <p className="fraco pequeno">{t("versao.privacidade")} {v.verificado_em ? t("versao.verificado", { quando: desde(v.verificado_em) }) : t("versao.nunca")}</p>
      {(erro || v.erro) && <div className="aviso erro" role="status">{erro || t("versao.falhou", { erro: v.erro! })}</div>}
    </Painel>
  );
}
