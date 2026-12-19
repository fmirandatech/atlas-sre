/**
 * Alertas: tudo o que está pedindo atenção, organizado por tipo, uma linha por item.
 *  - Casos do Atlas (chamados, hosts, workloads, coletores) com o pacote do investigador;
 *  - Alertas do Grafana do hub (lidos pelo sensor), com "abrir chamado" (o operador lê, edita e clica);
 *  - Certificados à direita. Cobertura de telemetria fica na Frota.
 * Clicar numa linha expande o detalhe; filtros por tipo, ambiente e severidade no topo.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { linkChamado } from "../chamados.ts";
import { core, postar, web, webSe, sobre, useDados } from "../api.ts";
import { agruparFalhas, classeFinal, nomeCurto, type FalhaResumo } from "../esteira-logica.ts";
import {
  Painel, Lampada, Copiar, Tabela, COR, desde, ROTULO_SEV, ROTULO_DESF,
  EtiquetaAmbiente, ambienteDoCaso, clusterComparavel, type Ambiente,
} from "../pecas.tsx";
import { t, nomeDaEstacao } from "../vocabulario.ts";
import { Despachar } from "./Missoes.tsx";

export type Grupo = "chamado" | "grafana" | "host" | "workload" | "coletor";
const GRUPOS: Array<{ id: Grupo; nome: string; dica: string }> = [
  { id: "chamado", nome: "Chamados", dica: "alertas do Zabbix que viraram chamado em seu nome" },
  { id: "grafana", nome: "Grafana", dica: "regras de alerta do Grafana do hub disparando agora" },
  { id: "host", nome: "Hosts", dica: "disco, memória e load medidos pelo Atlas" },
  { id: "workload", nome: "Workloads", dica: "deployments e serviços abaixo das réplicas" },
  { id: "coletor", nome: "Coletores", dica: "Prometheus que pararam de responder" },
];

export const grupoDoCaso = (c: any): Grupo | "cert" => {
  if (c.tipo === "chamado") return "chamado";
  const p = String(c.chave).split(":")[0];
  return p === "host" ? "host" : p === "kube" || p === "swarm" ? "workload" : p === "coletor" ? "coletor" : p === "cert" ? "cert" : "host";
};
export const sevDoGrafana = (s: string) => (s === "critica" ? "crit" : "warn");
const primeiraFrase = (t?: string | null) => (t ? (t.match(/^.*?[.!?](\s|$)/)?.[0] ?? t).trim() : "");

export interface Item {
  id: string; grupo: Grupo; sev: "crit" | "warn"; amb: Ambiente | null; protegido?: boolean;
  desde: string; caso?: any; alerta?: any; texto: string;
}

// ---- caso do Atlas -------------------------------------------------------------------------

function DetalheCaso({ c, grafana }: { c: any; grafana: any[] }) {
  const [despachar, setDespachar] = useState(false);
  const p = c.pacote;
  return (
    <div className="detalhe">
      {grafana.length > 0 && <div className="pequeno" style={{ marginBottom: 6 }}>Também no Grafana: {grafana.map((a) => <a key={a.chave} href={a.dados.link} target="_blank" rel="noreferrer" style={{ marginRight: 8 }}>{a.dados.nome}</a>)}</div>}
      {p ? <>
        <div>{p.resumo}</div>
        <div className="pequeno" style={{ marginTop: 4 }}><b>Sugestão:</b> {ROTULO_DESF[p.desfecho] ?? p.desfecho} · <b>quem deveria tratar</b> (sugestão, nada foi transferido): {p.time_dono} · certeza {p.confianca}</div>
        <details style={{ marginTop: 4 }}><summary>causa, ação e texto para o Jira</summary>
          <div className="pequeno" style={{ margin: "6px 0" }}><b>Causa:</b> {p.causa_provavel}</div>
          <div className="pequeno"><b>Ação:</b> {p.acao_proposta?.descricao}</div>
          {p.acao_proposta?.comandos?.length > 0 && <><pre className="cmd">{p.acao_proposta.comandos.join("\n")}</pre><Copiar texto={p.acao_proposta.comandos.join("\n")} rotulo="copiar comandos" /></>}
          {p.texto_jira && <><pre className="cmd" style={{ fontFamily: "var(--rotulo)" }}>{p.texto_jira}</pre><Copiar texto={c.chave_chamado ? `Para comentar no ${c.chave_chamado}:\n\n${p.texto_jira}` : p.texto_jira} rotulo="copiar texto" /></>}
        </details>
      </> : <div className="fraco pequeno">{c.pacote_status === "erro" ? `investigação falhou: ${c.pacote_erro}` : t("alertas.sem-diagnostico")}</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
        <button className="pilula contorno" style={{ ["--cor" as any]: COR.missao }} onClick={() => setDespachar(!despachar)}>{despachar ? "fechar" : t("alertas.despachar")}</button>
        {c.pacote_em && <span className="fraco pequeno">diagnóstico {desde(c.pacote_em)}</span>}
      </div>
      {despachar && <div style={{ marginTop: 8 }}><Despachar contexto={{ tipo: "caso", ref: c.chave }} aoCriar={(id) => { location.hash = `missao-${id}`; }}
        pronta={{ titulo: `Investigar: ${c.titulo}`.slice(0, 140), autonomia: "plano", resumo: `Investigar ${c.chave_chamado ?? c.titulo}: confirmar a causa com evidência, medir o impacto e propor a mitigação e quem deve tratar.`,
          pedido: "Investigue este caso a partir do contexto: confirme a causa com evidência (medições e logs), diga o impacto, proponha a mitigação com os comandos exatos e quem deve tratar a causa. Se houver chamado, deixe o texto curto para o Jira." }} /></div>}
    </div>
  );
}

// ---- alerta do Grafana -----------------------------------------------------------------------

function RascunhoChamado({ a, aoAbrir }: { a: any; aoAbrir: (chave: string) => void }) {
  const r = useDados(() => core(`/grafana/alertas/${encodeURIComponent(a.chave)}/rascunho`), 0, [a.chave]);
  const [resumo, setResumo] = useState<string | null>(null);
  const [descricao, setDescricao] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<{ erro?: boolean; texto: string; url?: string } | null>(null);
  if (r.erro) return <div className="aviso erro">{r.erro}</div>;
  if (!r.dados) return <div className="fraco pequeno">montando o rascunho…</div>;
  if (r.dados.existente) return <div className="pequeno">Já existe o chamado <a href={linkChamado(r.dados.existente) ?? undefined} target="_blank" rel="noreferrer">{r.dados.existente}</a> para este alerta.</div>;
  const res = resumo ?? r.dados.resumo, des = descricao ?? r.dados.descricao;
  const abrir = async () => {
    setEnviando(true); setMsg(null);
    try {
      const out = await postar("core", `/grafana/alertas/${encodeURIComponent(a.chave)}/chamado`, { resumo: res, descricao: des });
      setMsg({ texto: out.ja_existia ? `Já existia: ${out.chave}.` : `Chamado ${out.chave} aberto em seu nome.`, url: out.url });
      aoAbrir(out.chave);
    } catch (e: any) { setMsg({ erro: true, texto: e.message }); setConfirmar(false); }
    finally { setEnviando(false); }
  };
  if (msg && !msg.erro) return <div className="aviso">{msg.texto} {msg.url && <a href={msg.url} target="_blank" rel="noreferrer">abrir no Jira</a>}</div>;
  return (
    <div className="rascunho-chamado">
      <div className="fraco pequeno">Tarefa no DEVOPS, épico {r.dados.epico}, atribuída a você. Edite à vontade antes de abrir.</div>
      <input value={res} onChange={(e) => { setResumo(e.target.value); setConfirmar(false); }} aria-label="resumo do chamado" />
      <textarea rows={Math.min(8, des.split("\n").length + 1)} value={des} onChange={(e) => { setDescricao(e.target.value); setConfirmar(false); }} aria-label="descrição do chamado" />
      {msg?.erro && <div className="aviso erro">{msg.texto}</div>}
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        {!confirmar
          ? <button className="pilula" style={{ ["--cor" as any]: COR.alerta }} onClick={() => setConfirmar(true)}>abrir chamado DEVOPS</button>
          : <><span className="pequeno">Abre no Jira com a sua conta. Confirma?</span>
              <button className="pilula" style={{ ["--cor" as any]: COR.alerta }} disabled={enviando} onClick={abrir}>{enviando ? "abrindo…" : "sim, abrir"}</button>
              <button className="pilula contorno" onClick={() => setConfirmar(false)}>não</button></>}
        {(resumo !== null || descricao !== null) && <button className="pilula contorno" onClick={() => { setResumo(null); setDescricao(null); setConfirmar(false); }}>desfazer edição</button>}
      </div>
    </div>
  );
}

function DetalheGrafana({ a, aoMudar }: { a: any; aoMudar: () => void }) {
  const g = a.dados;
  const [modo, setModo] = useState<"nada" | "chamado" | "missao">("nada");
  const [chave, setChave] = useState<string | null>(a.chamado_key);
  return (
    <div className="detalhe">
      {g.resumo && g.ocorrencias.length === 1 && <div>{g.resumo}</div>}
      <div className="ocorrencias">
        {g.ocorrencias.slice(0, 12).map((o: any, i: number) => (
          <div key={i}>{/^[A-Za-z][A-Za-z0-9.-]*\d[A-Za-z0-9.-]*(\s|$)/.test(o.alvo) ? <a className="dado" href={`#host-${o.alvo.split(" ")[0]}`}>{o.alvo}</a> : <span className="dado">{o.alvo}</span>}{o.valor && <span className="fraco"> · {o.valor}</span>}{g.ocorrencias.length > 1 && o.resumo && <span className="fraco"> · {o.resumo}</span>}</div>
        ))}
        {g.ocorrencias.length > 12 && <div className="fraco">e mais {g.ocorrencias.length - 12}</div>}
      </div>
      {g.causa && <div className="pequeno"><b>Causa provável:</b> {g.causa}</div>}
      {g.acao && <div className="pequeno"><b>Ação sugerida:</b> {g.acao}</div>}
      <div className="fraco pequeno" style={{ marginTop: 4 }}>pasta {g.pasta ?? "-"} · domínio {g.dominio ?? "-"} · disparando desde {new Date(g.desde).toLocaleString("pt-BR")}{g.silenciado ? " · silenciado no Grafana" : ""}</div>
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
        <a className="pilula contorno" href={g.link} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>ver no Grafana</a>
        {chave
          ? <a className="pilula contorno" href={linkChamado(chave) ?? undefined} target="_blank" rel="noreferrer" style={{ textDecoration: "none", ["--cor" as any]: COR.saude }}>chamado {chave}</a>
          : a.status === "disparando" && <button className="pilula contorno" style={{ ["--cor" as any]: COR.alerta }} onClick={() => setModo(modo === "chamado" ? "nada" : "chamado")}>{modo === "chamado" ? "fechar rascunho" : "abrir chamado"}</button>}
        <button className="pilula contorno" style={{ ["--cor" as any]: COR.missao }} onClick={() => setModo(modo === "missao" ? "nada" : "missao")}>{modo === "missao" ? "fechar" : t("missoes.despachar.botao")}</button>
      </div>
      {modo === "chamado" && !chave && <RascunhoChamado a={a} aoAbrir={(k) => { setChave(k); aoMudar(); }} />}
      {modo === "missao" && <div style={{ marginTop: 8 }}>
        <Despachar contexto={chave ? { tipo: "chamado", ref: chave } : { tipo: "grafana", ref: a.chave }} aoCriar={(id) => { location.hash = `missao-${id}`; }}
          pronta={{ titulo: `Alerta: ${g.nome}${a.cluster ? ` [${a.cluster}]` : ""}`.slice(0, 140), autonomia: "plano",
            resumo: `Investigar o alerta "${g.nome}" (${g.ocorrencias.length} ocorrência${g.ocorrencias.length > 1 ? "s" : ""}${a.cluster ? `, ${a.cluster}` : ""}): causa com evidência, impacto, mitigação e quem deve tratar.`,
            pedido: "Investigue este alerta do Grafana a partir do contexto (labels, ocorrências, causa provável e ação sugerida da regra): confirme a causa com evidência, diga o impacto, proponha a mitigação com os comandos exatos e quem deve tratar. Se o alerta for ruído da regra, diga como ajustar a regra." }} />
      </div>}
    </div>
  );
}

// ---- linha -------------------------------------------------------------------------------------

export function Linha({ it, grafanaDoCaso, aoMudar, destacar }: { it: Item; grafanaDoCaso: (c: any) => any[]; aoMudar: () => void; destacar?: boolean }) {
  const [aberto, setAberto] = useState(!!destacar);
  // Veio de um clique na Ponte: abre, rola até aqui e acende por um instante.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (destacar) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [destacar]);
  const c = it.caso, a = it.alerta;
  const gf = c ? grafanaDoCaso(c) : [];
  const jira = linkChamado(c?.chave_chamado);
  const titulo = c
    ? (c.chave_chamado ? c.titulo.replace(c.chave_chamado, "").replace(/^\s*-\s*/, "").trim() : c.titulo)
    : a.dados.nome.replace(/\s*\[[^\]]+\]\s*$/, "");
  const linha1 = c ? primeiraFrase(c.pacote?.resumo) || (c.pacote_status === "erro" ? "investigação falhou" : "sem diagnóstico ainda")
    : [...new Set([a.cluster, a.dados.ocorrencias.length > 1 ? `${a.dados.ocorrencias.length} ocorrências` : a.dados.ocorrencias[0]?.alvo].filter(Boolean))].join(" · ");
  return (
    <div ref={ref} className={`alerta-linha ${aberto ? "aberto" : ""}${destacar ? " destacada" : ""}`}>
      <div className="cabeca" role="button" tabIndex={0} aria-expanded={aberto}
        onClick={() => setAberto(!aberto)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberto(!aberto); } }}>
        <Lampada estado={a?.status === "resolvido" ? "ok" : it.sev === "crit" ? "crit" : "atencao"} />
        {jira && <a href={jira} target="_blank" rel="noreferrer" className="dado" onClick={(e) => e.stopPropagation()}>{c.chave_chamado}</a>}
        <span className="tit" title={titulo}>{titulo}</span>
        {c?.hostname && !location.hash.startsWith("#host-") && <a href={`#host-${c.hostname}`} className="etiqueta" style={{ ["--cor" as any]: COR.saude, textDecoration: "none" }} onClick={(e) => e.stopPropagation()} title="abrir a ficha do host">ficha</a>}
        {it.sev === "crit" && <span className="etiqueta" style={{ ["--cor" as any]: COR.alerta }}>{ROTULO_SEV.crit}</span>}
        <EtiquetaAmbiente amb={it.amb} protegido={it.protegido} />
        {a?.chamado_key && <span className="etiqueta" style={{ ["--cor" as any]: COR.saude }}>{a.chamado_key}</span>}
        {a?.status === "resolvido" && <span className="etiqueta" style={{ ["--cor" as any]: "var(--ok)" }}>resolvido</span>}
        {gf.length > 0 && <span className="etiqueta" title={gf.map((x) => x.dados.nome).join("\n")}>também no Grafana</span>}
        <span className="linha1" title={linha1}>{linha1}</span>
        <span className="quando">{a?.status === "resolvido" ? `resolveu ${desde(a.resolvido_em)}` : desde(it.desde)}</span>
      </div>
      {aberto && (c ? <DetalheCaso c={c} grafana={gf} /> : <DetalheGrafana a={a} aoMudar={aoMudar} />)}
    </div>
  );
}

// ---- tela ----------------------------------------------------------------------------------------

/** abrir: id do item vindo da Ponte (#alertas?abrir=caso-12 ou gf-<chave>): abre e rola até ele. */
export function Alertas({ abrir }: { abrir?: string | null } = {}) {
  const ago = useDados(() => webSe("casos", "/api/agora"), 60000);
  const gra = useDados(() => webSe("grafana", "/api/grafana/alertas"), 60000);
  const cer = useDados(() => web("/api/certs"), 600000);
  const ci = useDados(async () => ((await sobre()).recursos ?? []).includes("esteira") ? core("/esteira/falhas?status=aberta&dias=7") : null, 60000);
  const ciInfra = useMemo(() => agruparFalhas((ci.dados?.falhas ?? []).filter((f: FalhaResumo) => classeFinal(f) === "infra")).flatMap((g) => g.itens), [ci.dados]);
  const [tipo, setTipo] = useState<Grupo | "todos">("todos");
  const [amb, setAmb] = useState<"todos" | "prod" | "nao-prod">("todos");
  const [soCrit, setSoCrit] = useState(false);
  const [resolvidos, setResolvidos] = useState(false);

  const casos: any[] = ago.dados?.casos ?? [];
  const alertasGf: any[] = gra.dados?.alertas ?? [];
  const certCasos = casos.filter((c) => grupoDoCaso(c) === "cert");

  const itens: Item[] = useMemo(() => [
    ...casos.filter((c) => grupoDoCaso(c) !== "cert").map((c): Item => ({
      id: `caso-${c.id}`, grupo: grupoDoCaso(c) as Grupo, sev: c.severity === "crit" ? "crit" : "warn",
      amb: ambienteDoCaso(c), protegido: c.classe === "protegido", desde: c.criado_em, caso: c,
      texto: `${c.titulo} ${c.hostname ?? ""} ${c.cluster ?? ""}`,
    })),
    ...alertasGf.map((a): Item => ({
      id: `gf-${a.chave}`, grupo: "grafana", sev: sevDoGrafana(a.severidade) as "crit" | "warn",
      amb: (a.ambiente as Ambiente) ?? null, desde: a.desde, alerta: a, texto: a.dados.nome,
    })),
  ], [casos, alertasGf]);

  /** Alertas do Grafana que apontam o mesmo host ou cluster de um caso do Atlas (não se fundem; só avisa). */
  const grafanaDoCaso = (c: any) => alertasGf.filter((a) => a.status === "disparando" && (
    (c.hostname && a.dados.ocorrencias.some((o: any) => o.alvo.split(" ")[0] === c.hostname)) ||
    (!c.hostname && (c.cluster || c.chave) && clusterComparavel(a.cluster) === clusterComparavel(c.cluster ?? String(c.chave).split(":")[1]))));

  const passaAmb = (i: Item) => amb === "todos" || (amb === "prod" ? i.amb === "prod" : i.amb !== "prod");
  const passaSev = (i: Item) => !soCrit || i.sev === "crit";
  const passaRes = (i: Item) => resolvidos || i.alerta?.status !== "resolvido";
  const base = itens.filter((i) => passaAmb(i) && passaSev(i) && passaRes(i));
  const visiveis = base.filter((i) => tipo === "todos" || i.grupo === tipo);
  const ordem = (x: Item, y: Item) =>
    (x.alerta?.status === "resolvido" ? 1 : 0) - (y.alerta?.status === "resolvido" ? 1 : 0)
    || (y.sev === "crit" ? 1 : 0) - (x.sev === "crit" ? 1 : 0)
    || (y.amb === "prod" ? 1 : 0) - (x.amb === "prod" ? 1 : 0)
    || String(x.desde).localeCompare(String(y.desde));
  const conta = (g: Grupo) => base.filter((i) => i.grupo === g).length;
  const ativos = itens.filter((i) => i.alerta?.status !== "resolvido");
  const nResolvidos = alertasGf.filter((a) => a.status === "resolvido").length;

  return (
    <div className="grade">
      <Painel titulo={`Alertas abertos (${ativos.length})`} cor={COR.alerta} classe="c8"
        acoes={gra.dados?.lido_em && <span className="fraco pequeno">Grafana lido {desde(gra.dados.lido_em)}</span>}>
        <div className="filtros-alertas" role="group" aria-label="filtros dos alertas">
          <div className="grupo-filtro"><span className="rotulo">tipo</span>
            <button className={`chip ${tipo === "todos" ? "on" : ""}`} onClick={() => setTipo("todos")}>todos<span className="n">{base.length}</span></button>
            {GRUPOS.map((g) => <button key={g.id} title={g.dica} className={`chip ${tipo === g.id ? "on" : ""}`} disabled={!conta(g.id) && tipo !== g.id} onClick={() => setTipo(tipo === g.id ? "todos" : g.id)}>{g.nome}<span className="n">{conta(g.id)}</span></button>)}
          </div>
          <div className="grupo-filtro"><span className="rotulo">ambiente</span>
            {(["todos", "prod", "nao-prod"] as const).map((x) => <button key={x} className={`chip ${amb === x ? "on" : ""}`} style={x === "nao-prod" ? { ["--cor" as any]: "var(--nao-producao)" } : x === "prod" ? { ["--cor" as any]: "var(--producao)" } : undefined} onClick={() => setAmb(x)}>{x === "todos" ? "todos" : x === "prod" ? "produção" : "não produtivo"}</button>)}
          </div>
          <div className="grupo-filtro">
            <button className={`chip ${soCrit ? "on" : ""}`} onClick={() => setSoCrit(!soCrit)}>só críticos</button>
            {nResolvidos > 0 && <button className={`chip ${resolvidos ? "on" : ""}`} style={{ ["--cor" as any]: "var(--ok)" }} onClick={() => setResolvidos(!resolvidos)}>resolvidos 24 h<span className="n">{nResolvidos}</span></button>}
          </div>
        </div>
        {GRUPOS.filter((g) => tipo === "todos" || tipo === g.id).map((g) => {
          const doGrupo = visiveis.filter((i) => i.grupo === g.id).sort(ordem);
          if (!doGrupo.length) return null;
          const crit = doGrupo.filter((i) => i.sev === "crit").length;
          return (
            <details key={g.id} className="grupo-alertas" open style={{ ["--cor" as any]: g.id === "grafana" ? "var(--frota)" : COR.alerta }}>
              <summary>{g.nome}<span className="n">{doGrupo.length}{crit ? ` · ${crit} crítico${crit > 1 ? "s" : ""}` : ""}</span><span className="fraco pequeno dica-grupo" style={{ textTransform: "none", letterSpacing: 0, fontFamily: "var(--corpo, inherit)", fontWeight: 400 }}>{g.dica}</span></summary>
              {doGrupo.map((i) => <Linha key={i.id} it={i} grafanaDoCaso={grafanaDoCaso} aoMudar={() => gra.recarregar()} destacar={abrir === i.id} />)}
            </details>
          );
        })}
        {!visiveis.length && <div className="vazio">{itens.length ? "Nada com estes filtros." : "Nenhum alerta aberto."}</div>}
        {ago.erro && <div className="aviso erro">{ago.erro}</div>}
        {gra.erro && <div className="aviso erro">Grafana: {gra.erro}</div>}
      </Painel>

      <div className="c4 alertas-lado" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {ci.dados && <Painel titulo={`Esteira: falhas de infra (${ciInfra.length})`} cor={ciInfra.length ? COR.alerta : COR.saude} acoes={<a className="pilula contorno" href="#esteira" style={{ textDecoration: "none" }}>esteira</a>}>
          {ciInfra.length ? ciInfra.slice(0, 8).map((f) => (
            <a key={f.id} className="linha-lista clicavel" href={`#esteira?abrir=ci-${f.id}`} title="abrir na Esteira">
              <Lampada estado="crit" />
              <div className="meio"><div className="titulo">{nomeCurto(f.projeto_caminho)} · {f.job_nome ?? "pipeline"}</div><div className="fraco pequeno">{f.squad ?? "seus repositórios"}{f.vezes > 1 ? ` · ${f.vezes}×` : ""} · {desde(f.falhou_em)}</div></div>
            </a>
          )) : <div className="vazio">Nenhuma pipeline quebrada por infraestrutura.</div>}
        </Painel>}
        <Painel titulo="Certificados" cor={COR.saude}>
          {certCasos.map((c) => (
            <div key={c.id} className="aviso" style={{ marginBottom: 6 }}><b>{c.titulo}</b>{c.pacote?.resumo && <div className="pequeno">{primeiraFrase(c.pacote.resumo)}</div>}</div>
          ))}
          <Tabela rotulo="Certificados e dias até vencer"><tbody>
            {(cer.dados ?? []).sort((a: any, b: any) => (a.dias ?? 1e9) - (b.dias ?? 1e9)).map((c: any) => (
              <tr key={c.target}><td><Lampada estado={c.severity === "ok" ? "ok" : c.severity === "crit" ? "crit" : "atencao"} /> {c.servername}{c.confiavel === false && <div className="fraco pequeno">nome ou cadeia não confere</div>}</td>
                <td className="dado" style={{ textAlign: "right" }}>{c.dias == null ? "-" : `${Math.round(c.dias)} d`}</td></tr>
            ))}
          </tbody></Tabela>
        </Painel>
        <div className="fraco pequeno" style={{ padding: "0 4px" }}>{t("alertas.cobertura")} <a href="#frota">{nomeDaEstacao("frota")}</a>.</div>
      </div>
    </div>
  );
}
