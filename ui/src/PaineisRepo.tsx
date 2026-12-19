/**
 * Painéis do repositório do pacote (plano 9B): PRs para revisar, os seus PRs, o CI do branch principal
 * e a sprint. Só leitura, pelo gh ou glab do pacote. Sem login, o painel diz o comando para entrar.
 */
import { useState } from "react";
import { core, postar, useDados } from "./api.ts";
import { Painel, Lampada, COR, desde } from "./pecas.tsx";
import { t as vt } from "./vocabulario.ts";

const LAMPADA_CI: Record<string, string> = { ok: "ok", falhou: "falhou", rodando: "rodando", cancelado: "cancelada" };
const ROTULO_CI: Record<string, string> = { ok: "CI passou", falhou: "CI falhou", rodando: "CI rodando", cancelado: "cancelado" };
const idade = (d: number) => (d === 0 ? "hoje" : d === 1 ? "há 1 dia" : `há ${d} dias`);
const nomePr = (provedor?: string) => (provedor === "gitlab" ? "MR" : "PR");

/** Erro do provedor (sem login, sem a ferramenta, sem repositório): o motivo e o que fazer. */
function Aviso({ d }: { d: any }) {
  return <div className="vazio"><div>{d.erro === "sem login" ? "O Atlas ainda não tem acesso a este repositório." : `Não deu para ler o repositório: ${d.erro}.`}</div>
    {d.como && <div className="fraco pequeno" style={{ marginTop: 4 }}>Como resolver: {d.como}</div>}</div>;
}

function Acoes({ url }: { url?: string }) {
  return url ? <a className="pilula contorno" href={url} target="_blank" rel="noreferrer" style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>abrir o repositório</a> : null;
}

export function PainelPrs({ de }: { de: "revisar" | "meus" | "parados" }) {
  const d = useDados<any>(() => core(`/repo/prs?de=${de}`), 120000);
  const t = useDados<any>(() => core("/tripulacao"), 0);
  const [pedido, setPedido] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const r = d.dados;
  const n = nomePr(r?.provedor);
  const titulo = de === "revisar" ? `${n}s para você revisar` : de === "parados" ? `${n}s parados (2 dias ou mais)` : `Os seus ${n}s`;
  const revisor = (t.dados?.tripulacao ?? []).find((m: any) => m.id === "revisor-de-mr" || /revis/i.test(`${m.cargo ?? ""} ${m.nome ?? ""}`));
  const pedirRevisao = async (p: any) => {
    setPedido(p.url); setErro("");
    try {
      const m = await postar("core", "/missoes", { pedido: `Revise o ${n} #${p.numero} (${p.titulo}): ${p.url}. Leia o diff, aponte problemas com arquivo e linha e termine com um parecer.`,
        agente: revisor.id, autonomia: "leitura", contexto_tipo: "pr", contexto_ref: p.url, titulo: `Revisar ${n} #${p.numero}`, origem: "ponte" });
      location.hash = `missao-${m.id}`;
    } catch (e: any) { setErro(e.message); } finally { setPedido(null); }
  };
  return (
    <Painel titulo={titulo} cor={COR.missao} classe="c6" acoes={<Acoes url={r?.repositorio} />}>
      {erro && <p className="pequeno">{erro}</p>}
      {d.erro ? <div className="vazio">Não deu para ler: {d.erro}</div>
        : !r ? <div className="vazio">lendo o repositório…</div>
        : r.erro ? <Aviso d={r} />
        : !r.itens.length ? <div className="vazio">{de === "revisar" ? `Nenhum ${n} esperando a sua revisão.` : de === "parados" ? `Nenhum ${n} parado: tudo andando.` : `Você não tem ${n}s abertos.`}</div>
        : r.itens.slice(0, 8).map((p: any) => (
          <div key={p.url} className="linha-lista">
            <Lampada estado={p.ci ? LAMPADA_CI[p.ci] : "fila"} titulo={p.ci ? ROTULO_CI[p.ci] : "sem CI"} />
            <a className="meio" href={p.url} target="_blank" rel="noreferrer" style={{ textDecoration: "none", color: "inherit" }} title={`abrir o ${n} no navegador`}>
              <div className="titulo">{p.rascunho ? "[rascunho] " : ""}{p.titulo}</div>
              <div className="fraco pequeno">#{p.numero} · {p.autor} · {idade(p.idade_dias)}{p.ci ? ` · ${ROTULO_CI[p.ci]}` : ""}{de === "meus" && p.revisores.length ? ` · revisão: ${p.revisores.join(", ")}` : ""}</div>
            </a>
            {de !== "meus" && revisor && <button className="pilula contorno" disabled={pedido === p.url} onClick={() => void pedirRevisao(p)} title={vt("paineis-repo.revisar.dica", { nome: revisor.nome })}>{vt("paineis-repo.revisar.botao")}</button>}
          </div>
        ))}
    </Painel>
  );
}

export function PainelCi() {
  const d = useDados<any>(() => core("/repo/ci"), 120000);
  const r = d.dados;
  return (
    <Painel titulo={`CI do branch principal${r?.ramo ? ` (${r.ramo})` : ""}`} cor={COR.saude} classe="c6" acoes={<Acoes url={r?.repositorio} />}>
      {d.erro ? <div className="vazio">Não deu para ler: {d.erro}</div>
        : !r ? <div className="vazio">lendo o repositório…</div>
        : r.erro ? <Aviso d={r} />
        : !r.execucoes.length ? <div className="vazio">Nenhuma execução do CI em {r.ramo}.</div>
        : r.execucoes.map((x: any) => (
          <a key={x.id} className="linha-lista clicavel" href={x.url} target="_blank" rel="noreferrer" title="abrir a execução no navegador">
            <Lampada estado={LAMPADA_CI[x.estado] ?? "fila"} titulo={ROTULO_CI[x.estado] ?? x.estado} />
            <div className="meio"><div className="titulo">{x.titulo}</div>
              <div className="fraco pequeno">{ROTULO_CI[x.estado] ?? x.estado} · {desde(x.em)}{x.duracao_s != null ? ` · ${Math.max(1, Math.round(x.duracao_s / 60))} min` : ""}</div></div>
          </a>
        ))}
    </Painel>
  );
}

export function PainelSprint() {
  const d = useDados<any>(() => core("/repo/issues?sprint=atual"), 300000);
  const r = d.dados;
  return (
    <Painel titulo={r?.marco ? `Sprint: ${r.marco}` : "Suas issues"} cor={COR.comms} classe="c6" acoes={<Acoes url={r?.repositorio} />}>
      {d.erro ? <div className="vazio">Não deu para ler: {d.erro}</div>
        : !r ? <div className="vazio">lendo o repositório…</div>
        : r.erro ? <Aviso d={r} />
        : <>
          <div className="fraco pequeno" style={{ marginBottom: 4 }}>{r.marco
            ? `${r.itens.length} com você${r.total_abertas_no_marco != null ? ` de ${r.total_abertas_no_marco} abertas na milestone` : ""}`
            : "Nenhuma milestone aberta: as issues abertas atribuídas a você."}</div>
          {r.itens.length ? r.itens.slice(0, 8).map((i: any) => (
            <a key={i.url} className="linha-lista clicavel" href={i.url} target="_blank" rel="noreferrer" title="abrir a issue no navegador">
              <Lampada estado="fila" titulo="aberta" />
              <div className="meio"><div className="titulo">{i.titulo}</div>
                <div className="fraco pequeno">#{i.numero} · {idade(i.idade_dias)}{i.rotulos.length ? ` · ${i.rotulos.slice(0, 3).join(", ")}` : ""}</div></div>
            </a>
          )) : <div className="vazio">Nenhuma issue aberta com você.</div>}
        </>}
    </Painel>
  );
}
