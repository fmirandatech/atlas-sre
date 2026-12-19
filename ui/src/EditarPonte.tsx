/**
 * A Ponte de cada pessoa (plano 9A): as preferências (papel e painéis) e o editor. Com a entrada, elas
 * ficam na conta, por pacote: o papel geral (das boas-vindas) vale onde a pessoa não escolheu outro, e o
 * editor grava a escolha só deste pacote. Sem a entrada (porta direta), ficam neste navegador.
 */
import { useEffect, useState } from "react";
import { BASE } from "./api.ts";
import { Painel, COR } from "./pecas.tsx";
import { PAINEIS, PAPEIS, PADRAO } from "./paineis.ts";
import { t } from "./vocabulario.ts";

export interface Preferencias { funcao: string | null; ponte: string[] | null; funcao_geral?: string | null; do_pacote?: boolean; limpar?: boolean }
const LOCAL = "atlas.ponte";
/** O pacote desta Ponte (atrás da entrada, a base é /<id>). */
const PACOTE = BASE ? BASE.slice(1) : null;
const lerEu = () => fetch(`/entrada/eu${PACOTE ? `?pacote=${encodeURIComponent(PACOTE)}` : ""}`).then((r) => (r.ok ? r.json() : null));

export function usePreferencias() {
  const [pref, setPref] = useState<Preferencias>({ funcao: null, ponte: null });
  useEffect(() => {
    if (BASE) void lerEu().then((d) => d && setPref({ funcao: d.funcao ?? null, ponte: d.ponte ?? null, funcao_geral: d.funcao_geral ?? null, do_pacote: !!d.do_pacote })).catch(() => {});
    else { try { setPref({ funcao: null, ponte: null, ...JSON.parse(localStorage.getItem(LOCAL) ?? "{}") }); } catch { /* sem armazenamento */ } }
  }, []);
  const salvarPonte = async (p: Partial<Preferencias>) => {
    const novo = { ...pref, ...p };
    if (BASE) {
      const r = await fetch("/entrada/preferencias", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...p, ...(PACOTE ? { pacote: PACOTE } : {}) }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro ?? `erro ${r.status}`);
      const d = await lerEu().catch(() => null);
      setPref(d ? { funcao: d.funcao ?? null, ponte: d.ponte ?? null, funcao_geral: d.funcao_geral ?? null, do_pacote: !!d.do_pacote } : novo);
      return;
    } else { try { localStorage.setItem(LOCAL, JSON.stringify(novo)); } catch { /* ok */ } }
    setPref(novo);
  };
  return { pref, salvarPonte };
}

export function EditarPonte({ ponte, funcao, funcaoGeral, doPacote, disponiveis, aoSalvar, aoFechar }: {
  ponte: string[] | null; funcao: string | null; funcaoGeral?: string | null; doPacote?: boolean; disponiveis: Set<string>;
  aoSalvar: (p: Partial<Preferencias>) => Promise<void>; aoFechar: () => void;
}) {
  const [papel, setPapel] = useState(funcao ?? "outro");
  const [lista, setLista] = useState<string[]>(ponte?.length ? ponte : PADRAO[funcao ?? "outro"]);
  const [msg, setMsg] = useState("");
  const mover = (id: string, d: number) => setLista((l) => {
    const i = l.indexOf(id), j = i + d;
    if (i < 0 || j < 0 || j >= l.length) return l;
    const c = [...l]; [c[i], c[j]] = [c[j], c[i]]; return c;
  });
  const alternar = (id: string) => setLista((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const salvar = async (p: Partial<Preferencias>) => { try { await aoSalvar(p); aoFechar(); } catch (e: any) { setMsg(e.message); } };
  const ordenados = [...lista.map((id) => PAINEIS.find((p) => p.id === id)!).filter(Boolean), ...PAINEIS.filter((p) => !lista.includes(p.id))];
  return (
    <Painel titulo={t("editar-ponte.titulo")} cor={COR.missao} classe="c12">
      <p className="pequeno">{PACOTE
        ? <>{t("editar-ponte.sua.no-pacote", { pacote: PACOTE })} {doPacote ? <>Aqui você escolheu um papel próprio; nos outros pacotes vale o seu papel geral ({PAPEIS.find((p) => p.id === funcaoGeral)?.nome ?? "Outro"}).</> : <>Este pacote segue o seu papel geral ({PAPEIS.find((p) => p.id === funcaoGeral)?.nome ?? "Outro"}); salvar aqui muda só este pacote.</>}</>
        : t("editar-ponte.sua.geral")}</p>
      <label className="campo">{PACOTE ? "O seu papel neste pacote" : "O seu papel"}
        <select value={papel} onChange={(e) => { setPapel(e.target.value); setLista(PADRAO[e.target.value]); }}>
          {PAPEIS.map((p) => <option key={p.id} value={p.id}>{p.nome}: {p.descricao}</option>)}
        </select>
      </label>
      <ol className="editar-ponte">
        {ordenados.map((p) => {
          const ligado = lista.includes(p.id), semFonte = !p.sempre && !disponiveis.has(p.id);
          const pos = lista.indexOf(p.id);
          return (
            <li key={p.id} className={`${ligado ? "ligado" : ""} ${semFonte ? "sem-fonte" : ""}`}>
              <label className="alvo-toque"><input type="checkbox" checked={ligado} onChange={() => alternar(p.id)} /> <b>{p.nome}</b></label>
              <span className="pequeno fraco descricao-painel">{p.descricao}{semFonte ? " · este pacote não tem fonte para ele (aparece onde tiver)" : ""}</span>
              {ligado && <span className="setas">
                <button type="button" className="seta alvo-toque" disabled={pos === 0} onClick={() => mover(p.id, -1)} aria-label={`subir ${p.nome}`} title="subir">↑</button>
                <button type="button" className="seta alvo-toque" disabled={pos === lista.length - 1} onClick={() => mover(p.id, 1)} aria-label={`descer ${p.nome}`} title="descer">↓</button>
              </span>}
            </li>
          );
        })}
      </ol>
      {msg && <p className="pequeno">{msg}</p>}
      <div className="linha-botoes">
        <button className="pilula" style={{ ["--cor" as any]: COR.missao }} onClick={() => void salvar({ funcao: papel, ponte: lista })}>salvar</button>
        <button className="pilula contorno" onClick={() => void salvar({ funcao: papel, ponte: null })} title="a ordem padrão do papel escolhido">voltar ao padrão do papel</button>
        {PACOTE && doPacote && <button className="pilula contorno" onClick={() => void salvar({ limpar: true })} title="este pacote volta a seguir o papel escolhido nas boas-vindas">voltar ao papel geral</button>}
        <button className="pilula contorno" onClick={aoFechar}>cancelar</button>
      </div>
    </Painel>
  );
}
