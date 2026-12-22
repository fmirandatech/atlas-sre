/**
 * Transmissão de uma missão: o que o agente pensa, consulta e conclui, ao vivo.
 * Aqui o operador aprova ou nega o portão, intervém no meio, interrompe e assume no
 * terminal (quando o motor permite).
 */
import { opcaoSempre } from "../permissao-logica.ts";
import { useEffect, useRef, useState } from "react";
import { linkChamado } from "../chamados.ts";
import { core, postar, useDados, useTransmissao, webSe, sobre, BASE, type Evento } from "../api.ts";
import { quemAgiu } from "../quem.ts";
import { TrilhaLista } from "../TrilhaLista.tsx";
import { Conversa } from "./Conversa.tsx";

// Quem está vendo e o operador da configuração: para dizer "Você" ou o nome de quem agiu.
const QUEM: { operador: string; eu: string | null } = { operador: "", eu: null };
void sobre().then((s: any) => { QUEM.operador = String(s?.operador ?? ""); }).catch(() => {});
if (BASE) void fetch("/entrada/eu").then((r) => r.ok ? r.json() : null).then((d) => { QUEM.eu = d?.nome ?? null; }).catch(() => {});
import { Painel, Lampada, Copiar, Md, COR, desde, hora, ROTULO_ESTADO_MISSAO } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { blocosDoFollowup, secoesDoFollowup } from "../followup.ts";
import { bipe } from "../som.ts";
import { useAnexos, AreaAnexos, AnexosEnviados } from "../anexos.tsx";
import { Progresso } from "../progresso.tsx";
import { conversaDepoisDaEntrega, NOTA_FOLLOWUP } from "../progresso-logica.ts";
import { EtiquetaEntrega, chamadoDaMissao, pedidoDeExecucao } from "../entrega.tsx";
import { Despachar } from "./Missoes.tsx";
import { AUTONOMIAS, ROTULO_ESFORCO } from "../../../src/core/autonomia.ts";
import { textoEntrePacotes } from "../../../src/core/trilha.ts";
import { CorpoMensageiro, type EscolhaMensageiro } from "../CartaoMensageiro.tsx";
import { ehMensageiro, envioDoCartao } from "../mensageiro-logica.ts";

/** Atalho para a nota da missão no Diário de bordo (se o pacote registrou uma). */
export function NoDiario({ id }: { id: number }) {
  const n = useDados(() => webSe("diario", `/api/diario/da-missao?id=${id}`).catch(() => null), 0, [id]);
  if (!n.dados?.caminho) return null;
  return <a className="pilula contorno" href={`#diario?nota=${encodeURIComponent(n.dados.caminho)}`} style={{ textDecoration: "none", ["--cor" as any]: COR.comms }}>{t("missao.nota.diario")}</a>;
}

/**
 * Follow-up de chamado: tela de decisão. No topo só o que decide (próximo passo, decisão,
 * comentário editável com "postar comentário", Teams); o resto fica recolhido.
 * Postar: quem posta é o atlas-core, com a conta do operador, depois do clique dele.
 */
function DecisaoFollowup({ missao }: { missao: any }) {
  const sec = secoesDoFollowup(missao.resultado);
  const b = blocosDoFollowup(missao.resultado);
  const chave: string = missao.contexto_ref;
  // Veredito: só a primeira frase (o motivo fica em "por que esta decisão").
  const decisao = ((sec.decisao ?? "").split("\n")[0].match(/^.*?[.;:](\s|$)/)?.[0] ?? (sec.decisao ?? "").split("\n")[0]).replace(/[.;:]\s*$/, "");
  const tomDecisao = /^encaminhar/i.test(decisao) ? COR.alerta : /fechamento/i.test(decisao) ? "var(--ok)" : COR.saude;
  const teamsUtil = b.teams && !/n[aã]o [eé] preciso/i.test(sec.teams ?? "");

  return (
    <Painel titulo={`Decisão · ${chave}`} cor={COR.comms} classe="c12" acoes={
      <a className="pilula contorno" href={linkChamado(chave) ?? undefined} target="_blank" rel="noreferrer">abrir no Jira</a>}>
      <div className="decisao-topo">
        <div className="proximo"><span className="rotulo">próximo passo</span>{sec.proximo ?? "não informado"}</div>
        {decisao && <div className="veredito" style={{ ["--cor" as any]: tomDecisao }}><span className="rotulo">decisão</span>{decisao}</div>}
      </div>

      {b.jira && <ComentarioParaPostar missaoId={missao.id} chave={chave} inicial={b.jira} />}

      {teamsUtil && <details className="decisao-detalhe"><summary>mensagem de Teams</summary>
        <pre className="cmd" style={{ whiteSpace: "pre-wrap" }}>{b.teams}</pre><Copiar texto={b.teams!} rotulo="copiar mensagem" />
      </details>}
      {sec.situacao && <details className="decisao-detalhe"><summary>situação</summary><Md texto={sec.situacao} /></details>}
      {sec.decisao && sec.decisao.trim() !== decisao && <details className="decisao-detalhe"><summary>por que esta decisão</summary><Md texto={sec.decisao} /></details>}
    </Painel>
  );
}

/**
 * Comentário pronto para o chamado, editável, com "postar comentário" (quem posta é o atlas-core,
 * com a conta do operador, depois do clique dele; uma vez por missão). Serve ao follow-up e a qualquer
 * missão sobre chamado que entregue um bloco ```jira.
 */
export function ComentarioParaPostar({ missaoId, chave, inicial }: { missaoId: number; chave: string; inicial: string }) {
  const post = useDados(() => core(`/chamados/postado/${missaoId}`), 0, [missaoId]);
  const [texto, setTexto] = useState(inicial);
  const [estado, setEstado] = useState<"rascunho" | "confirmar" | "postando">("rascunho");
  const [msg, setMsg] = useState<string | null>(null);
  const postado = post.dados;
  const postar_ = async () => {
    setEstado("postando"); setMsg(null);
    try {
      const r = await postar("core", `/chamados/${chave}/comentar`, { texto, missao_id: missaoId });
      bipe("janela");
      setMsg(r.mencionados?.length ? `Postado, com menção a ${r.mencionados.join(", ")}.` : "Postado.");
      post.recarregar();
    } catch (e: any) { setMsg(e.message); }
    setEstado("rascunho");
  };
  return (
    <div className="decisao-bloco">
      <div className="rotulo">comentário no {chave}</div>
      {postado ? <>
        <pre className="cmd" style={{ whiteSpace: "pre-wrap" }}>{postado.texto}</pre>
        <div className="pequeno" style={{ color: "var(--ok)" }}>
          Postado {desde(postado.criado_em)} · <a href={postado.url} target="_blank" rel="noreferrer">ver no Jira</a>
        </div>
      </> : <>
        <textarea rows={Math.min(10, Math.max(3, Math.ceil(texto.length / 170) + texto.split("\n").length))} value={texto} disabled={estado === "postando"}
          onChange={(e) => { setTexto(e.target.value); if (estado === "confirmar") setEstado("rascunho"); }} aria-label="comentário a postar" />
        <div className="decisao-botoes">
          {estado === "confirmar" ? <>
            <span className="pequeno">Postar no {chave} com a sua conta? @Nome vira menção e notifica a pessoa.</span>
            <button className="pilula" style={{ ["--cor" as any]: "var(--ok)" }} onClick={postar_}>confirmar e postar</button>
            <button className="pilula contorno" onClick={() => setEstado("rascunho")}>voltar</button>
          </> : <>
            <button className="pilula" style={{ ["--cor" as any]: "var(--ok)" }} disabled={estado === "postando" || texto.trim().length < 10}
              onClick={() => setEstado("confirmar")}>{estado === "postando" ? "postando…" : "postar comentário"}</button>
            {texto !== inicial && <button className="pilula contorno" onClick={() => setTexto(inicial)}>desfazer edição</button>}
            <Copiar texto={texto} rotulo="copiar" />
          </>}
        </div>
      </>}
      {msg && <div className="aviso" style={{ marginTop: 8 }}>{msg}</div>}
    </div>
  );
}

/**
 * Planejar primeiro: o plano pronto, editável, com aprovar e executar (mesma sessão; cada ação ainda
 * pede aprovação), pedir outro plano ou recusar.
 */
export function AprovarPlano({ missao, aoDecidir }: { missao: any; aoDecidir: () => void }) {
  const ap = (missao.aprovacoes ?? []).find((a: any) => a.ferramenta === "plano" && a.estado === "pendente");
  const plano = ap?.resumo ?? "";
  const [texto, setTexto] = useState("");
  const [modo, setModo] = useState<"ver" | "ajustar" | "refazer">("ver");
  const [msg, setMsg] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const decidir = async (decisao: "aprovar" | "refazer" | "recusar") => {
    setEnviando(true); setMsg(null);
    try { await postar("core", `/missoes/${missao.id}/plano`, { decisao, texto: texto.trim() || undefined }); bipe("janela"); aoDecidir(); }
    catch (e: any) { setMsg(e.message); } finally { setEnviando(false); }
  };
  return (
    <Painel titulo="Plano para aprovar" cor="var(--aguardo)" classe="c12 materializa">
      <div className="pequeno fraco" style={{ marginBottom: 6 }}>A missão investigou só lendo e montou o plano. Aprovando, ela executa na mesma sessão, e cada ação que muda o ambiente ainda pede a sua aprovação.</div>
      <div className="plano-texto"><Md texto={plano} /></div>
      {modo !== "ver" && <textarea rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} style={{ width: "100%", marginTop: 8 }}
        placeholder={modo === "ajustar" ? "Ajustes para a execução (ex.: pule o passo 3; no passo 2 use só o host X)" : "O que deve mudar no plano?"} aria-label="ajustes do plano" />}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button className="pilula" style={{ ["--cor" as any]: "var(--ok)" }} disabled={enviando} onClick={() => decidir("aprovar")}>{modo === "ajustar" && texto.trim() ? "aprovar com ajustes e executar" : "aprovar e executar"}</button>
        {modo === "ver" && <button className="pilula contorno" onClick={() => setModo("ajustar")}>ajustar antes</button>}
        {modo !== "refazer" ? <button className="pilula contorno" onClick={() => setModo("refazer")}>pedir outro plano</button>
          : <button className="pilula contorno" disabled={enviando || !texto.trim()} onClick={() => decidir("refazer")}>enviar e refazer</button>}
        <button className="pilula contorno" style={{ ["--cor" as any]: COR.alerta }} disabled={enviando} onClick={() => decidir("recusar")}>recusar</button>
        {msg && <span className="pequeno" style={{ color: "var(--alerta)" }}>{msg}</span>}
      </div>
    </Painel>
  );
}

/** Depois de um diagnóstico sobre chamado: despachar a execução para o time de demanda. */
export function DespacharExecucao({ missao, chave }: { missao: any; chave: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div style={{ marginTop: 8 }}>
      <button className="pilula" style={{ ["--cor" as any]: COR.missao }} onClick={() => setAberto(!aberto)}>{aberto ? "fechar" : t("missao.executar.botao")}</button>
      {aberto && <div style={{ marginTop: 8 }}>
        <Despachar contexto={{ tipo: "chamado", ref: chave }} aoCriar={(id) => { location.hash = `missao-${id}`; }}
          inicial={{ pedido: pedidoDeExecucao(missao, chave), titulo: `Execução da demanda do ${chave} (a partir da missão ${missao.id})`, origem: "demanda", agente: "time-demanda", autonomia: "propoe" }} />
      </div>}
    </div>
  );
}

/** Assumir a sessão onde o operador configurou (Herdr, terminal, tmux...), ou copiar o comando. */
export function AssumirNoTerminal({ missao }: { missao: any }) {
  const [estado, setEstado] = useState<"parado" | "abrindo">("parado");
  const [msg, setMsg] = useState<string | null>(null);
  const modo = missao.assumir?.modo ?? "copiar";
  const abrir = async () => {
    setEstado("abrindo"); setMsg(null);
    try { const r = await postar("core", `/missoes/${missao.id}/assumir`); bipe("janela"); setMsg(r.mensagem); }
    catch (e: any) { setMsg(e.message); }
    setEstado("parado");
  };
  return (
    <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      {modo !== "copiar" && <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={estado === "abrindo"} onClick={abrir}>
        {estado === "abrindo" ? "abrindo…" : missao.assumir.rotulo}</button>}
      <Copiar texto={missao.terminal} rotulo="copiar comando" />
      <a className="pequeno fraco" href="#configuracao" title="Escolher onde assumir a sessão (Configuração › Atlas)">onde abrir?</a>
      {msg && <span className="pequeno" style={{ color: /não |erro|instalado/i.test(msg) ? "var(--alerta)" : "var(--ok)" }}>{msg}</span>}
    </span>
  );
}

/** O cartão de uma missão em outro pacote: tudo o que vai ser entregue, e o texto inteiro (longo, rola). */
function PedidoEmPacote({ p }: { p: any }) {
  const mensagem = p.tipo === "mensagem";
  return (
    <div className="pedido-em-pacote">
      <div>{mensagem ? t("missao.pedido-em-mensagem.titulo", { missao: p.missao }) : t("missao.pedido-em-pacote.titulo", { pacote: p.pacote_nome })}</div>
      <dl>
        <dt>{t("missao.pedido-em-pacote.pacote")}</dt><dd>{p.pacote_nome} <span className="fraco">({p.pacote})</span></dd>
        {mensagem ? <><dt>{t("missao.pedido-em-pacote.missao")}</dt><dd><a href={`#missao-${p.missao}`}>{p.missao}</a> <span className="fraco">{p.missao_titulo}</span></dd></>
          : <><dt>{t("missao.pedido-em-pacote.agente")}</dt><dd>{p.agente_nome} <span className="fraco">(@{p.agente})</span></dd>
            <dt>{t("missao.pedido-em-pacote.modo")}</dt><dd>{p.modo_nome}</dd></>}
      </dl>
      <pre className="cmd" tabIndex={0} aria-label={t("missao.pedido-em-pacote.texto")}>{p.pedido}</pre>
      <div className="pequeno fraco">{p.terminal ? t("missao.pedido-em-pacote.terminal", { terminal: p.terminal, conta: p.conta ?? "?" }) : t("missao.pedido-em-pacote.efeito")}</div>
    </div>
  );
}

export function Aprovacao({ a, aoDecidir }: { a: any; aoDecidir?: () => void }) {
  const [obs, setObs] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [escolha, setEscolha] = useState<EscolhaMensageiro>({});
  const [erroCartao, setErroCartao] = useState("");
  const mensageiro = ehMensageiro(a);
  const decidir = async (decisao: "aprovar" | "negar" | "sempre") => {
    let corpo: Record<string, unknown> = { decisao, observacao: obs || undefined };
    if (mensageiro && decisao !== "sempre") {
      const e = envioDoCartao(a, decisao, { obs, ...escolha });
      if (!e.ok) { setErroCartao(e.erro); return; }
      corpo = e.corpo;
    }
    setEnviando(true); setErroCartao("");
    try { await postar("core", `/aprovacoes/${a.id}`, corpo); aoDecidir?.(); }
    catch (err: any) { setErroCartao(String(err?.message ?? err)); }
    finally { setEnviando(false); }
  };
  const prod = a.classe === "prod" || a.classe === "fora do inventário";
  const harness = a.categoria === "harness";
  const sempre = opcaoSempre(a);
  // Pedido a outro pacote: uma ressalva escrita ao aprovar não chegaria ao agente de lá. Com texto, só se nega.
  const soNega = !!a.pedido && !!obs.trim() && a.categoria !== "mensageiro-continuar";
  if (a.ferramenta === "plano") return (
    <div className="aprovacao" style={{ marginBottom: 8 }}>
      <h4>Plano para aprovar{a.missao_titulo ? ` · missão ${a.missao_id}: ${a.missao_titulo}` : ""}</h4>
      <div className="pequeno fraco">{String(a.resumo ?? "").split("\n").slice(0, 3).join(" ").slice(0, 240)}…</div>
      <a className="pilula" href={`#missao-${a.missao_id}`} style={{ ["--cor" as any]: "var(--ok)", textDecoration: "none", display: "inline-block", marginTop: 6 }}>abrir e decidir</a>
    </div>
  );
  return (
    <div className="aprovacao" data-aprovacao={a.id} style={{ marginBottom: 8 }}>
      <h4>{harness ? "O agente pede permissão" : "Pedido de aprovação"}{a.missao_titulo ? ` · missão ${a.missao_id}: ${a.missao_titulo}` : ""}</h4>
      {mensageiro ? <CorpoMensageiro a={a} escolha={escolha} mudar={setEscolha} /> : a.pedido ? <PedidoEmPacote p={a.pedido} /> : <div>{a.resumo}</div>}
      {a.comando && !a.pedido && (a.categoria === "harness" && /^(Edit|MultiEdit|Write)$/.test(a.ferramenta)
        ? <pre className="cmd diferenca">{String(a.comando).split("\n").map((l: string, i: number) => <span key={i} className={l.startsWith("+") && !l.startsWith("+++") ? "mais" : l.startsWith("-") && !l.startsWith("---") ? "menos" : l.startsWith("@@") ? "trecho" : undefined}>{l}{"\n"}</span>)}</pre>
        : <pre className="cmd">{a.host && a.ferramenta === "ssh_comando" ? `ssh ${a.host}  ` : ""}{a.comando}</pre>)}
      <div className="pequeno" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "4px 0 8px" }}>
        {a.host && <span className="etiqueta" title={harness ? "o agente quer acessar fora da pasta do pacote" : undefined}>{harness ? `fora da pasta: ${a.host}` : a.host}</span>}
        {!harness && !a.pedido && <span className="etiqueta" style={{ ["--cor" as any]: prod ? COR.alerta : COR.saude }}>{prod ? "produção" : a.classe ?? "-"}</span>}
        <span className="fraco">pedido {desde(a.pedida_em)}</span>
      </div>
      {/* No celular, a observação e os botões ocupam a largura inteira, um por linha (aprovacao-botoes em missoes.css). */}
      <div className="aprovacao-botoes">
        <input value={obs} onChange={(e) => setObs(e.target.value)} placeholder={a.pedido ? t("missao.pedido-em-pacote.motivo") : "observação (opcional)"} aria-label={a.pedido ? t("missao.pedido-em-pacote.motivo-rotulo") : "observação"} />
        <button className="pilula" style={{ ["--cor" as any]: "var(--ok)" }} disabled={enviando || soNega} onClick={() => decidir("aprovar")}>{harness ? "permitir uma vez" : "aprovar"}</button>
        {sempre && <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={enviando} onClick={() => decidir("sempre")}
          aria-describedby={`sempre-${a.id}`}>{sempre.botao}</button>}
        <button className="pilula" style={{ ["--cor" as any]: COR.alerta }} disabled={enviando} onClick={() => decidir("negar")}>negar</button>
      </div>
      {soNega && <div className="pequeno" role="status">{t("missao.pedido-em-pacote.com-motivo")}</div>}
      {erroCartao && <div className="pequeno" role="alert">{erroCartao}</div>}
      {sempre && <div id={`sempre-${a.id}`} className="pequeno fraco explica-sempre">
        "{sempre.botao[0].toUpperCase() + sempre.botao.slice(1)}" <b>{sempre.efeito}</b>. {sempre.alcance}
      </div>}
    </div>
  );
}

/** O que você já conversou com o agente depois da entrega (pergunta e resposta), acima da caixa. */
function ConversaAnterior({ eventos, lider }: { eventos: Evento[]; lider?: string | null }) {
  const c = conversaDepoisDaEntrega(eventos as any, lider);
  if (!c.length) return null;
  return (
    <div className="conversa-anterior">
      {c.map((x) => (
        <div key={x.id} className="troca">
          <div className="voce"><b>Você:</b> {x.voce}</div>
          <div className="atlas">{x.atlas ? <Md texto={x.atlas} /> : <span className="fraco">sem resposta em texto (a decisão acima já é a resposta)</span>}</div>
        </div>
      ))}
    </div>
  );
}

// Pedidos do harness (plano 6A) e os estados em português.
const HARNESS = new Set(["Bash", "Edit", "MultiEdit", "Write", "Read", "Grep", "Glob", "WebFetch", "WebSearch", "NotebookEdit"]);
const ROTULO_APROVACAO: Record<string, string> = { pendente: "esperando você", aprovada: "permitida", "aprovada-sempre": "permitida sempre neste pacote", negada: "negada", expirada: "expirou sem resposta" };

function linhaEvento(e: Evento) {
  const d = e.dados ?? {};
  switch (e.tipo) {
    case "texto": return <Md texto={d.texto} />;
    case "ferramenta": return <>{d.nome} <span className="fraco">{JSON.stringify(d.entrada ?? {}).slice(0, 260)}</span></>;
    case "resultado": return <details><summary>{d.erro ? "resultado com erro" : "resultado"}</summary><pre className="cmd">{d.resumo}</pre></details>;
    case "subagente": return <>{d.fase === "inicio" ? "▶ subagente" : "■ subagente"} <b>{d.nome}</b> {d.tarefa ?? d.resumo ?? ""}</>;
    case "intervencao": return <>{quemAgiu(e, QUEM.operador, QUEM.eu)}: {String(d.texto ?? "").replace(NOTA_FOLLOWUP, "")}{d.anexos?.length ? <AnexosEnviados anexos={d.anexos} /> : null}</>;
    case "aprovacao": return d.automatica ? <>Portão: aprovado automaticamente ({d.regra}) · {d.resumo}</>
      : <>{HARNESS.has(d.ferramenta) || /^aprovada-sempre$/.test(d.estado) ? "Permissão" : "Portão"}: {ROTULO_APROVACAO[d.estado] ?? d.estado}{e.agente === "operador" ? ` por ${quemAgiu(e, QUEM.operador, QUEM.eu) === "Você" ? "você" : quemAgiu(e, QUEM.operador, QUEM.eu)}` : ""}{d.resumo ? ` · ${d.resumo}` : ""}{d.observacao ? ` (${d.observacao})` : ""}</>;
    case "pedido": return <>{textoEntrePacotes(d, (chave, v) => t(chave as any, v as any))}</>;
    case "estado": return <>{d.de ? `${ROTULO_ESTADO_MISSAO[d.de] ?? d.de} → ` : ""}{ROTULO_ESTADO_MISSAO[d.para] ?? d.para}{d.motivo ? ` · ${d.motivo}` : ""}</>;
    case "custo": return <span className="fraco">{d.custo_usd != null ? `US$ ${Number(d.custo_usd).toFixed(3)}` : `${d.tokens ?? "?"} tokens`} · {d.turnos ?? "?"} turnos</span>;
    default: return <>{JSON.stringify(d).slice(0, 300)}</>;
  }
}

/** Trilha da missão (plano 6B): as ações em lista, recarregada quando chegam eventos novos. */
function TrilhaDaMissao({ id, n }: { id: number; n: number }) {
  const t = useDados<any>(() => core(`/missoes/${id}/trilha`), 0, [id, n]);
  const itens: any[] = t.dados?.trilha ?? [];
  return (
    <Painel titulo="Trilha" cor={COR.comms} classe="c12">
      <details>
        <summary className="pequeno">{itens.length} ações registradas: comandos, edições, leituras e permissões · <a href="#trilha">trilha do pacote</a></summary>
        <TrilhaLista itens={itens} />
      </details>
    </Painel>
  );
}

export function Missao({ id }: { id: number }) {
  const m = useDados(() => core(`/missoes/${id}`), 0, [id]);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [texto, setTexto] = useState("");
  const ax = useAnexos();
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (m.dados) setEventos(m.dados.eventos); }, [m.dados]);
  const conectado = useTransmissao(id, (e) => {
    setEventos((l) => (l.some((x) => x.id === e.id) ? l : [...l, e]));
    if (e.tipo === "estado" || e.tipo === "aprovacao") m.recarregar();
  });
  // A transmissão voltou: recarrega para pegar o que chegou enquanto ela estava fora.
  const antes = useRef(conectado);
  useEffect(() => { if (conectado && !antes.current) m.recarregar(); antes.current = conectado; }, [conectado]);
  // Rede de segurança: com a missão em andamento, consulta a cada 15 s (um pedido de permissão não pode passar despercebido).
  const emAndamento = ["fila", "rodando", "aguardando"].includes(m.dados?.estado);
  useEffect(() => { if (!emAndamento) return; const t = setInterval(() => m.recarregar(), 15000); return () => clearInterval(t); }, [emAndamento]);

  if (m.erro) return <div className="aviso erro">Missão {id}: {m.erro}</div>;
  if (!m.dados) return <div className="vazio">carregando a missão {id}…</div>;
  const d = m.dados;
  const viva = ["fila", "rodando", "aguardando"].includes(d.estado);
  const pendentes = (d.aprovacoes ?? []).filter((a: any) => a.estado === "pendente");
  const podeContinuar = !viva && d.capacidades?.retomarNoTerminal && d.sessao;

  // Tela de decisão só para o follow-up terminado (seções fixas); rodando de novo, volta a tela normal com o ao vivo.
  const followup = !viva && d.contexto_tipo === "chamado" && !!d.resultado && /^##\s+Pr[oó]ximo passo/mi.test(d.resultado);
  const enviar = async () => {
    if (ax.enviando) { setMsg("Espere os anexos terminarem de subir."); return; }
    // Continuar sem texto: o agente retoma de onde parou. Intervir sem texto não faz sentido.
    let t = texto.trim() || (ax.ids.length ? "Veja os anexos." : viva ? "" : "Continue de onde parou e conclua a entrega.");
    if (!t) { setMsg("Escreva a instrução para o agente."); return; }
    // Conversa sobre a decisão do follow-up: a resposta termina de novo com as seções, para a tela de decisão continuar valendo.
    if (followup) t += "\n\n(Responda o que pedi. No fim, entregue de novo as seções do follow-up completas, começando por \"## Próximo passo\", já com o que mudou por causa desta conversa; se nada mudou, repita como estavam.)";
    try { await postar("core", `/missoes/${id}/intervir`, { texto: t, anexos: ax.ids }); setTexto(""); ax.limpar(); setMsg(null); m.recarregar(); }
    catch (e: any) { setMsg(e.message); }
  };

  const chave = chamadoDaMissao(d);
  const entrega = d.entrega ?? (d.estado === "concluida" ? { tipo: "diagnostico", resumo: "nada foi alterado no ambiente; o chamado segue aberto", itens: [] } : null);
  const blocoJira = d.resultado ? blocosDoFollowup(d.resultado).jira : null;
  const transmissao = (
    <div className="transmissao">
      {eventos.map((e) => (
        <div key={e.id} className={`ev ${e.tipo}`}>
          <span className="quando">{hora(e.em)}<br /><span style={{ color: "var(--missao)" }}>{e.agente && e.agente !== d.agente ? e.agente : ""}</span></span>
          <div className="o-que">{linhaEvento(e)}</div>
        </div>
      ))}
      {!eventos.length && <div className="vazio">Ainda sem eventos.</div>}
    </div>
  );
  // Conversa com o Imediato (sala de controle): sem etiqueta de entrega nem a instrução interna.
  const conversa = d.agente === "imediato";
  const continuar = viva || podeContinuar ? <>
    <AreaAnexos a={ax}>
      <textarea rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="instrução" onPaste={ax.aoColar}
        placeholder={viva ? "Mande uma instrução: o agente recebe no meio da missão."
          : followup ? "Pergunte, corrija o rumo ou dê contexto (ex.: \"esse time já recusou isso antes, veja o último comentário\"). O agente continua na mesma sessão, com tudo o que já leu, e refaz a decisão e o comentário se precisar."
          : conversa ? t("missao.conversa.dica")
          : "A missão terminou. Escreva o que mais quer, ou deixe vazio para o agente continuar de onde parou."}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void enviar(); }} />
    </AreaAnexos>
    <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
      <button className="pilula" style={{ ["--cor" as any]: COR.missao }} onClick={enviar} disabled={ax.enviando}>{ax.enviando ? "enviando anexos…" : viva ? "enviar" : followup ? "enviar ao agente" : "continuar"}</button>
    </div>
    {msg && <div className="aviso erro">{msg}</div>}
  </> : <div className="vazio">{t("missao.encerrada.sem-continuar")}</div>;

  // Follow-up terminado: tela de decisão enxuta; o detalhe fica recolhido.
  if (followup) return (
    <div className="grade leitura">
      <Painel titulo={`Missão ${id}`} cor={COR.missao} classe="c12" acoes={<>
        {d.terminal && <AssumirNoTerminal missao={d} />}
        {d.terminal && <NoDiario id={id} />}
        <a className="pilula contorno" href="#missoes" style={{ textDecoration: "none" }}>voltar ao quadro</a>
      </>}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Lampada estado={d.estado} /><span className="titulo" style={{ fontSize: 18, fontWeight: 600 }}>{d.titulo}</span>
        </div>
        <div className="fraco pequeno" style={{ marginTop: 4 }}>
          {ROTULO_ESTADO_MISSAO[d.estado]} {desde(d.terminada_em ?? d.criada_em)}{Number(d.custo_usd) ? ` · US$ ${Number(d.custo_usd).toFixed(2)}` : ""}{d.turnos ? ` · ${d.turnos} turnos` : ""}
        </div>
      </Painel>
      <DecisaoFollowup missao={d} />
      <Painel titulo="Conversar com o agente" cor={COR.missao} classe="c12">
        <ConversaAnterior eventos={eventos} lider={d.agente} />
        {continuar}
        <div className="fraco pequeno" style={{ marginTop: 4 }}><span className="dica-teclado">Ctrl+Enter envia. </span>O comentário acima só vai para o Jira quando você clicar em "postar comentário".</div>
      </Painel>
      <div className="c12 decisao-mais">
        <details><summary>resultado completo</summary><Md texto={d.resultado} /><Copiar texto={d.resultado} /></details>
        <details><summary>{t("missao.transmissao.resumo", { n: eventos.length })}</summary>{transmissao}</details>
        <details><summary>pedido</summary><div className="pequeno" style={{ whiteSpace: "pre-wrap" }}>{d.pedido}</div></details>
      </div>
    </div>
  );

  // Plano 8: a missão é uma conversa (como o Claude Code no terminal).
  return <Conversa d={d} eventos={eventos} recarregar={m.recarregar} />;
}
