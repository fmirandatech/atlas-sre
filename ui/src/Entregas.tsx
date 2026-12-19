/**
 * Entregas da tripulação (plano 10): as cópias de trabalho dos agentes que escrevem código, com o
 * branch e o MR de cada uma. Na Ponte (painel) e na missão (uma linha com o descartar).
 */
import { useState } from "react";
import { core, postar, useDados } from "./api.ts";
import { Painel, Lampada, COR, useSecaoVazia } from "./pecas.tsx";
import { useAvatares } from "./Tripulacao.tsx";
import { rotuloDaEntrega, velha } from "./entregas-logica.ts";
import { t } from "./vocabulario.ts";

export function PainelEntregas({ classe = "c12" }: { classe?: string }) {
  const d = useDados<any>(() => core("/trabalho"), 60000);
  const avatar = useAvatares();
  const lista: any[] = d.dados?.copias ?? [];
  useSecaoVazia(!lista.length);
  if (!lista.length) return null;
  return (
    <Painel titulo={t("paineis.entregas.nome")} cor={COR.missao} classe={classe}>
      <p className="pequeno fraco">O que os agentes estão entregando em branches próprios. A sua pasta e o seu branch não são tocados; o MR é seu para revisar.</p>
      {lista.map((c) => (
        <div key={c.missao} className="linha-lista">
          <img src={avatar(c.agente)} alt="" width={24} height={24} />
          <div className="meio">
            <a className="titulo" href={`#missao-${c.missao}`} style={{ color: "inherit" }}>{c.titulo ?? `missão ${c.missao}`}</a>
            <div className="fraco pequeno">{rotuloDaEntrega(c)}{c.idade_dias != null ? ` · há ${c.idade_dias} dia${c.idade_dias === 1 ? "" : "s"}` : ""}
              {velha(c.idade_dias) && <b style={{ color: "var(--aguardo)" }}> · esquecida? revise ou descarte</b>}</div>
          </div>
          {c.mr ? <a className="pilula contorno" href={c.mr.url} target="_blank" rel="noreferrer" style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>abrir o MR</a>
            : <Lampada estado={c.pendente ? "aguardando" : "fila"} titulo={c.pendente ? "mudanças não commitadas" : "sem MR"} />}
        </div>
      ))}
    </Painel>
  );
}

/** A linha da cópia de trabalho no topo da missão, com o MR e o descartar. */
export function CopiaDaMissao({ missao }: { missao: { id: number; ramo?: string | null; pasta_trabalho?: string | null; estado: string } }) {
  const d = useDados<any>(() => (missao.pasta_trabalho ? core("/trabalho") : Promise.resolve(null)), 60000, [missao.pasta_trabalho]);
  const [msg, setMsg] = useState(""), [pendente, setPendente] = useState(false), [feito, setFeito] = useState(false);
  if (!missao.ramo) return null;
  const c = (d.dados?.copias ?? []).find((x: any) => x.missao === missao.id);
  const viva = ["fila", "rodando", "aguardando"].includes(missao.estado);
  const descartar = async (forcar: boolean) => {
    setMsg("");
    try { await postar("core", `/missoes/${missao.id}/trabalho/descartar`, { forcar }); setFeito(true); setPendente(false); d.recarregar(); }
    catch (e: any) { if (/confirme para descartar/.test(e.message)) { setPendente(true); setMsg(e.message); } else setMsg(e.message); }
  };
  return (
    <div className="cv-copia pequeno">
      <span>branch <code>{missao.ramo}</code></span>
      {missao.pasta_trabalho && !feito ? <span className="fraco"> · cópia de trabalho em <code>{missao.pasta_trabalho}</code></span> : <span className="fraco"> · sem cópia local (o branch remoto, se houver, continua)</span>}
      {c?.mr && <> · <a href={c.mr.url} target="_blank" rel="noreferrer">MR !{c.mr.numero} ({c.mr.estado})</a></>}
      {missao.pasta_trabalho && !feito && !viva && !pendente && <button className="pilula contorno" onClick={() => void descartar(false)} title="apaga a cópia e o branch local; o que já foi publicado (push) e o MR ficam; se houver trabalho não publicado, pede confirmação">descartar a cópia</button>}
      {pendente && <> · <b>descartar perderia trabalho.</b> <button className="pilula" style={{ ["--cor" as any]: "var(--alerta)" }} onClick={() => void descartar(true)}>descartar mesmo assim</button> <button className="pilula contorno" onClick={() => setPendente(false)}>manter</button></>}
      {msg && <span className="erro"> {msg}</span>}
    </div>
  );
}

/** Carga da tripulação (9C reduzida): por agente, o que faz, o que espera você e o custo do período. */
export function PainelCarga() {
  const d = useDados<any>(() => core("/tripulacao/carga?dias=7"), 30000);
  const avatar = useAvatares();
  const lista: any[] = d.dados?.carga ?? [];
  useSecaoVazia(!lista.length);
  if (!lista.length) return null;
  const total = lista.reduce((s, c) => s + c.custo_usd, 0);
  return (
    <Painel titulo={t("paineis.carga.nome")} cor={COR.missao} classe="c6" acoes={<span className="fraco pequeno">últimos 7 dias · US$ {total.toFixed(2)}</span>}>
      {lista.map((c) => (
        <a key={c.agente} className="linha-lista clicavel" href={`#missoes?agente=${c.agente}`} title="ver as missões deste agente">
          <img src={avatar(c.agente)} alt="" width={24} height={24} />
          <div className="meio"><div className="titulo">{c.nome}{c.esperando ? <b style={{ color: "var(--aguardo)" }}> · esperando você ({c.esperando})</b> : ""}</div>
            <div className="fraco pequeno">{c.andamento ? `${c.andamento} em andamento · ` : "livre · "}{c.concluidas} concluída{c.concluidas === 1 ? "" : "s"}{c.falhadas ? ` · ${c.falhadas} falhou` : ""} · US$ {c.custo_usd.toFixed(2)}</div></div>
          <Lampada estado={c.esperando ? "aguardando" : c.andamento ? "rodando" : "ok"} />
        </a>
      ))}
    </Painel>
  );
}
