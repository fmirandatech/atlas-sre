/**
 * Estação Tripulação: os agentes do pacote (um arquivo cada em .atlas/agentes), o que cada um faz agora,
 * a carga e as entregas. Os agentes do projeto (.claude/agents da pasta) entram direto. Editar um deles grava
 * nome, descrição e instruções no arquivo do projeto, e cargo, cor e teto de autonomia numa sobreposição do
 * Atlas. Quem administra cria, edita e tira agentes da tripulação, numa página própria (#tripulacao?editar=<id>
 * ou #tripulacao?novo). O agente só restringe: a autonomia máxima dele limita as missões dele.
 */
import { avatarDe } from "../Tripulacao.tsx";
import { useState } from "react";
import { core, postar, useDados, BASE } from "../api.ts";
import { Painel, COR } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { brasao, rotuloEstado } from "../tripulacao.ts";
import { AUTONOMIAS } from "../../../src/core/autonomia.ts";
import { usePreferencias } from "../EditarPonte.tsx";
import { PAPEIS } from "../paineis.ts";
import { PainelEntregas, PainelCarga } from "../Entregas.tsx";

const VAZIO = { id: "", nome: "", cargo: "", descricao: "", cor: "", autonomia_max: "", instrucoes: "", origem: "atlas" };

export function EstacaoTripulacao({ editar, novo }: { editar?: string | null; novo?: boolean }) {
  const eu = useDados<any>(() => BASE ? fetch("/entrada/eu").then((r) => r.ok ? r.json() : null) : Promise.resolve(null), 0);
  const admin = !BASE || eu.dados?.papel === "admin";
  const agora = useDados<any>(() => core("/tripulacao"), 10000);
  const estado = (id: string) => (agora.dados?.tripulacao ?? []).find((m: any) => m.id === id);
  const l = useDados<any>(() => core("/config/agentes"), 0);
  const cat = useDados<any>(() => core("/config/agentes/catalogo"), 0);
  const dec = useDados<any>(() => core("/config/agentes/declarados"), 0);
  const declarados: any[] = dec.dados?.declarados ?? [];
  const { pref } = usePreferencias();
  const papel = pref.funcao ?? "outro", nomePapel = PAPEIS.find((p) => p.id === papel)?.nome ?? "Outro";
  // O catálogo: primeiro os agentes do seu papel neste pacote, na ordem da tripulação inicial.
  const catalogo: any[] = [...(cat.dados?.catalogo ?? [])].sort((a, b) => Number(b.papeis?.includes(papel)) - Number(a.papeis?.includes(papel)));
  const [msg, setMsg] = useState("");
  const recarregar = () => { l.recarregar(); cat.recarregar(); agora.recarregar(); };
  const fazer = async (p: Promise<unknown>, ok: string) => { setMsg(""); try { await p; setMsg(ok); recarregar(); } catch (e: any) { setMsg(e.message); } };
  const todos: any[] = l.dados?.agentes ?? [];
  const agentes = todos.filter((a) => !a.oculto);
  const fora = todos.filter((a) => a.oculto);

  if (admin && (novo || editar)) {
    const atual = editar ? todos.find((a) => a.id === editar) : null;
    if (editar && !l.dados) return <div className="grade"><Painel titulo="Editar agente" cor={COR.missao} classe="c12"><div className="vazio">{t("estacao-tripulacao.lendo")}</div></Painel></div>;
    if (editar && !atual) return <div className="grade"><Painel titulo="Editar agente" cor={COR.missao} classe="c12"><p className="pequeno">Não achei o agente @{editar} neste pacote.</p><a className="pilula contorno" href="#tripulacao" style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>{t("estacao-tripulacao.voltar")}</a></Painel></div>;
    return <EditarAgente key={editar ?? "novo"} inicial={atual ? { ...VAZIO, ...atual } : VAZIO} editando={!!atual} pastas={l.dados} />;
  }

  return (
    <div className="grade">
      <Painel titulo={t("estacao-tripulacao.titulo")} cor={COR.missao} classe="c12"
        acoes={admin ? <a className="pilula contorno" href="#tripulacao?novo" style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>novo agente</a> : undefined}>
        <p className="pequeno">Cada agente é um colega com um trabalho: nome, cargo, instruções e o quanto pode agir sozinho. {t("estacao-tripulacao.intro.chamar")} <b>@id</b> no começo do pedido. Os agentes que o projeto já tem para o Claude Code ({l.dados?.projeto ?? ".claude/agents"}) entram sozinhos e seguem o arquivo do projeto; os criados aqui ficam em {l.dados?.pasta ?? ".atlas/agentes"}.</p>
        {msg && <p className="pequeno">{msg}</p>}
        <div className="lista-tripulacao">
          {agentes.map((a) => (
            <div key={a.id} className="cartao-tripulante">
              <img src={avatarDe(a, a.id)} alt="" width={44} height={44} />
              <div>
                <b>{a.nome ?? a.id}</b> <span className="fraco">@{a.id}</span>{a.origem === "projeto" && <span className="selo proj" title={`vem de .claude/agents/${a.id}.md: as instruções seguem o arquivo do projeto`}>do projeto</span>}
                {a.cargo && <div className="pequeno">{a.cargo}</div>}
                <div className="pequeno descricao-cartao" title={a.descricao || undefined}>{a.erro ?? (a.descricao || (a.cargo ? "" : "sem descrição"))}</div>
                {a.autonomia_max && <div className="pequeno fraco">no máximo: {AUTONOMIAS[a.autonomia_max]}</div>}
                {!a.erro && <div className="pequeno fraco">{estado(a.id) ? rotuloEstado(estado(a.id)) : "livre"}</div>}
                {a.divergente && <Divergencia a={a} admin={admin} fazer={fazer} />}
              </div>
              <div className="acoes-cartao">
              {!a.erro && <Despachar m={estado(a.id)} id={a.id} />}
              {admin && !a.erro && <a className="pilula contorno" href={`#tripulacao?editar=${a.id}`} style={{ ["--cor" as any]: COR.comms, textDecoration: "none" }}>editar</a>}
              {admin && <button className="pilula contorno" style={{ ["--cor" as any]: "var(--texto-fraco)" }} onClick={() => void fazer(postar("core", `/config/agentes/${a.id}/remover`), a.origem === "projeto" ? t("estacao-tripulacao.saiu.projeto", { nome: a.nome ?? a.id }) : t("estacao-tripulacao.saiu.arquivo", { nome: a.nome ?? a.id }))}>{a.origem === "projeto" ? t("estacao-tripulacao.tirar") : "remover"}</button>}
              </div>
            </div>
          ))}
          {fora.length > 0 && <div className="pequeno fraco linha-inteira" style={{ marginTop: 8 }}>{t("estacao-tripulacao.fora")} {fora.map((a) => (
          <span key={a.id} style={{ marginRight: 12 }}>{a.erro ? <>@{a.id}: <span style={{ color: "var(--alerta)" }}>{a.erro}</span>; corrija em .claude/agents/{a.id}.md</> : a.orfa ? <>@{a.id} (sem o arquivo do projeto){admin && <> <button className="alvo-toque" onClick={() => void fazer(postar("core", `/config/agentes/${a.id}/remover`), `a configuração de @${a.id} foi guardada como .removido`)}>apagar a configuração</button></>}</>
            : <>{a.nome} <span className="fraco">@{a.id}</span>{admin && <> <button className="alvo-toque" onClick={() => void fazer(postar("core", `/config/agentes/${a.id}/voltar`), t("estacao-tripulacao.voltou", { nome: a.nome }))}>trazer de volta</button></>}</>}</span>))}</div>}
        {!agentes.length && <p className="pequeno fraco linha-inteira">{declarados.length ? t("estacao-tripulacao.vazio.declarados") : admin ? "Nenhum agente ainda: o Atlas geral atende sozinho. Adicione um do catálogo ou crie um seu (novo agente)." : t("estacao-tripulacao.vazio.operador")}</p>}
        </div>
      </Painel>

      {declarados.length > 0 && (
        <Painel titulo="Declarados na configuração do pacote" cor={COR.missao} classe="c12">
          <p className="pequeno">{t("estacao-tripulacao.declarados.origem")} {t("estacao-tripulacao.declarados.uso")}</p>
          <div className="lista-tripulacao">
            {declarados.map((a) => (
              <div key={a.id} className="cartao-tripulante">
                <img src={avatarDe(a, a.id)} alt="" width={44} height={44} />
                <div>
                  <b>{a.nome}</b> <span className="fraco">@{a.id}</span>
                  <div className="pequeno">{a.tipo === "time" ? "time (um líder com membros)" : a.cargo || "agente"}</div>
                  {a.descricao && <div className="pequeno descricao-cartao" title={a.descricao}>{a.descricao}</div>}
                  <div className="pequeno fraco">{estado(a.id) ? rotuloEstado(estado(a.id)) : "livre"}</div>
                </div>
                <div className="acoes-cartao"><Despachar m={estado(a.id)} id={a.id} /></div>
              </div>
            ))}
          </div>
        </Painel>
      )}

      <PainelCarga />
      <PainelEntregas classe="c6" />
      {!admin && <Painel titulo={t("estacao-tripulacao.montar.titulo")} cor={COR.comms} classe="c12"><p className="pequeno">{t("estacao-tripulacao.montar.operador")}</p></Painel>}
      {admin && <Painel titulo="Catálogo: agentes prontos" cor={COR.comms} classe="c12">
        <p className="pequeno">Comece por um agente pronto e ajuste depois (editar). Cada um já vem com o trabalho, as instruções e um limite do que pode fazer sozinho. Primeiro aparecem os do seu papel neste pacote (<b>{nomePapel}</b>): é a equipe que você lidera.</p>
        <div className="catalogo-tripulacao">
          {catalogo.map((a: any) => (
            <div key={a.id} className="cartao-catalogo">
              <img src={brasao(a.nome, a.cor)} alt="" width={48} height={48} />
              <div className="quem"><b>{a.nome}</b>{a.cargo && a.cargo !== a.nome && <div className="pequeno">{a.cargo}</div>}</div>
              <div className="pequeno sobre">{a.descricao}</div>
              <div className="pequeno fraco limite">no máximo: {AUTONOMIAS[a.autonomia_max] ?? a.autonomia_max}{a.papeis?.includes(papel) ? ` · do seu papel (${nomePapel})` : ""}{a.trabalho === "copia" ? " · trabalha num branch próprio e entrega MR" : ""}</div>
              <div className="acao">{a.ja ? <span className="pequeno fraco">{t("estacao-tripulacao.catalogo.ja")}</span>
                : <button className="pilula contorno" style={{ ["--cor" as any]: COR.comms }} onClick={() => void fazer(postar("core", "/config/agentes/catalogo", { ids: [a.id] }), t("estacao-tripulacao.entrou", { nome: a.nome }))}>adicionar</button>}</div>
            </div>
          ))}
        </div>
      </Painel>}

    </div>
  );
}

/** A página de criar ou editar um agente. Num agente do projeto, o texto vai para o arquivo dele (.claude/agents). */
function EditarAgente({ inicial, editando, pastas }: { inicial: typeof VAZIO; editando: boolean; pastas: any }) {
  const [f, setF] = useState<typeof VAZIO>(inicial);
  const [msg, setMsg] = useState("");
  const [gravando, setGravando] = useState(false);
  const doProjeto = f.origem === "projeto";
  const campo = (k: keyof typeof VAZIO) => (e: any) => setF({ ...f, [k]: k === "id" ? e.target.value.toLowerCase() : e.target.value });
  const salvar = async () => {
    setMsg(""); setGravando(true);
    try { await postar("core", "/config/agentes", f); location.hash = "#tripulacao"; }
    catch (e: any) { setMsg(e.message); } finally { setGravando(false); }
  };
  const voltar = <a className="pilula contorno" href="#tripulacao" style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>{t("estacao-tripulacao.voltar")}</a>;
  return (
    <div className="grade">
      <Painel titulo={editando ? `Editar ${f.nome || f.id}${doProjeto ? " (do projeto)" : ""}` : "Novo agente"} cor={COR.missao} classe="c12" acoes={voltar}>
        <form className="form-tripulante" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
          <img src={brasao(f.nome || "?", f.cor)} alt="" width={64} height={64} />
          {doProjeto && <p className="pequeno campo largo"><b>Este agente é do projeto.</b> Nome, descrição e instruções ficam em {pastas?.projeto ?? ".claude/agents"}/{f.id}.md: salvar muda esse arquivo, que também vale no Claude Code e vai para o git do projeto. Cargo, cor e o quanto pode agir sozinho são só do Atlas e não mexem nele.</p>}
          {!doProjeto && <p className="pequeno campo largo">O agente fica em {pastas?.pasta ?? ".atlas/agentes"}/{f.id || "<id>"}.md.</p>}
          <label className="campo">id (para @menção) <input value={f.id} onChange={campo("id")} disabled={editando} required pattern="[a-z][a-z0-9\-]{1,39}" placeholder="revisor" /></label>
          <label className="campo">nome <input value={f.nome} onChange={campo("nome")} required maxLength={60} placeholder="Revisor" /></label>
          <label className="campo">cargo <input value={f.cargo} onChange={campo("cargo")} maxLength={80} placeholder="Revisor de MR" /></label>
          <label className="campo">cor <input value={f.cor} onChange={campo("cor")} placeholder="#rrggbb" pattern="#[0-9a-fA-F]{6}" /></label>
          <label className="campo largo">para que serve (uma linha) <input value={f.descricao} onChange={campo("descricao")} maxLength={500} /></label>
          <label className="campo largo">o quanto pode agir sozinho (no máximo)
            <select value={f.autonomia_max} onChange={campo("autonomia_max")}>
              <option value="">o que a missão pedir</option>
              {Object.entries(AUTONOMIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
          <label className="campo largo">instruções (como ele trabalha) <textarea rows={22} value={f.instrucoes} onChange={campo("instrucoes")} maxLength={20000}
            placeholder="Você revisa merge requests deste projeto. Leia o diff e os arquivos ligados, aponte bugs e riscos com o trecho exato, e termine com um parecer: aprovar, aprovar com ajustes ou pedir mudanças." /></label>
          {msg && <p className="pequeno campo largo" style={{ color: "var(--alerta)" }}>{msg}</p>}
          <div className="campo largo acoes-form">
            <button className="pilula" disabled={gravando} style={{ ["--cor" as any]: COR.missao }}>{gravando ? "salvando…" : editando ? (doProjeto ? "Salvar no projeto" : "Salvar") : "Criar agente"}</button>
            {voltar}
          </div>
        </form>
      </Painel>
    </div>
  );
}

/** Livre: abre o despacho já com o agente. Ocupado: abre a missão dele. */
function Despachar({ m, id }: { m?: { estado: string; missao?: number }; id: string }) {
  return m?.missao
    ? <a className="pilula contorno" href={`#missao-${m.missao}`} style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>{m.estado === "esperando" ? "responder" : "ver a missão"}</a>
    : <a className="pilula contorno" href={`#missoes?agente=${id}`} style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>{t("estacao-tripulacao.despachar")}</a>;
}

/** A cópia do Atlas difere do agente do projeto: mostra as duas e deixa escolher. */
function Divergencia({ a, admin, fazer }: { a: any; admin: boolean; fazer: (p: Promise<unknown>, ok: string) => Promise<void> }) {
  return (
    <div className="pequeno" style={{ marginTop: 4 }}>
      <b style={{ color: "var(--aguardo)" }}>A cópia do Atlas está diferente do arquivo do projeto.</b> Hoje vale a do Atlas.
      <details><summary>ver as duas</summary>
        <div className="grade" style={{ gap: 8 }}>
          <div className="c6"><div className="fraco">do projeto (.claude/agents/{a.id}.md)</div><pre style={{ whiteSpace: "pre-wrap" }}>{a.instrucoes_do_projeto}</pre></div>
          <div className="c6"><div className="fraco">do Atlas (.atlas/agentes/{a.id}.md)</div><pre style={{ whiteSpace: "pre-wrap" }}>{a.instrucoes}</pre></div>
        </div>
      </details>
      {admin && <div style={{ marginTop: 4 }}>
        <button className="alvo-toque" onClick={() => void fazer(postar("core", `/config/agentes/${a.id}/divergencia`, { usar: "projeto" }), `${a.nome} segue o arquivo do projeto (a cópia ficou guardada como .removido)`)}>usar a do projeto</button>
        <button className="alvo-toque" onClick={() => void fazer(postar("core", `/config/agentes/${a.id}/divergencia`, { usar: "atlas" }), `${a.nome} fica com a versão do Atlas`)}>manter a do Atlas</button>
      </div>}
    </div>
  );
}
