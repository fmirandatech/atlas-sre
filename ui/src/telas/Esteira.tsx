/**
 * Esteira: falhas de pipeline das squads que o operador apoia e dos repositórios dele, lidas pelo
 * Vigia de pipelines. Cada falha vem com a triagem grátis (infra ou aplicação), o texto para quem
 * disparou e o despacho de missão. O Atlas não comenta, não dispara pipeline e não manda mensagem.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { core, postar, useDados, sobre } from "../api.ts";
import { PainelCi } from "../PaineisRepo.tsx";
import { LarguraDaSecao } from "../pecas.tsx";
import { Painel, Copiar, COR, desde } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { Despachar } from "./Missoes.tsx";
import { agruparFalhas, textoParaQuemDisparou, classeFinal, ROTULO_CLASSE, nomeCurto, type FalhaResumo } from "../esteira-logica.ts";

const COR_CLASSE = { infra: COR.alerta, aplicacao: COR.comms, indefinida: COR.frota } as const;

function FimDoLog({ id }: { id: number }) {
  const f = useDados(() => core(`/esteira/falhas/${id}`), 0, [id]);
  if (f.erro) return <div className="aviso erro">{f.erro}</div>;
  if (!f.dados) return <div className="fraco pequeno">lendo…</div>;
  return <pre className="cmd esteira-log">{f.dados.trecho || "(log vazio)"}</pre>;
}

function LinhaFalha({ f, aoMudar, destacar }: { f: FalhaResumo; aoMudar: () => void; destacar: boolean }) {
  const [aberta, setAberta] = useState(destacar);
  const [log, setLog] = useState(false);
  const [despachar, setDespachar] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (destacar) ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [destacar]);
  const mudar = async (acao: "ignorar" | "reabrir") => { setMsg(null); try { await postar("core", `/esteira/falhas/${f.id}/${acao}`); aoMudar(); } catch (e: any) { setMsg(e.message); } };
  const texto = textoParaQuemDisparou(f);
  const classe = classeFinal(f);
  const [analisando, setAnalisando] = useState(false);
  const analisar = async () => {
    setMsg(null); setAnalisando(true);
    try { await postar("core", `/esteira/falhas/${f.id}/analisar`); aoMudar(); } catch (e: any) { setMsg(e.message); }
    setAnalisando(false);
  };
  const a = f.analise;
  return (
    <div ref={ref} className={`alerta-linha esteira-linha ${aberta ? "aberto" : ""} ${destacar ? "destacada" : ""} ${f.status !== "aberta" ? "apagada" : ""}`}>
      <div className="cabeca" role="button" tabIndex={0} aria-expanded={aberta} onClick={() => setAberta(!aberta)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberta(!aberta); } }}>
        <span className="selo esteira-classe" style={{ ["--cor" as any]: COR_CLASSE[classe] }} title={a ? "classe da análise por IA" : "classe da triagem por regra"}>{ROTULO_CLASSE[classe]}{a ? " ✦" : ""}</span>
        <span className="tit">{nomeCurto(f.projeto_caminho)} · {f.job_nome ?? "pipeline"}</span>
        <span className="linha1">{f.ref ? `${f.ref} · ` : ""}{f.linha_erro ?? ""}</span>
        <span className="quando">{f.vezes > 1 ? `${f.vezes}× · ` : ""}{f.disparado_por ? `@${f.disparado_por} · ` : ""}{f.status === "resolvida" ? "resolvida · " : f.status === "ignorada" ? "ignorada · " : ""}{desde(f.falhou_em)}</span>
      </div>
      {aberta && <div className="detalhe">
        {f.linha_erro && <div className="dado esteira-erro">{f.linha_erro}</div>}
        <div className="pequeno" style={{ marginTop: 6 }}>
          {f.dica ? <><b>Triagem:</b> {f.dica}.</> : <span className="fraco">{t("esteira.sem-regra")}</span>}
          {f.failure_reason && <span className="fraco"> · motivo do GitLab: {f.failure_reason}</span>}
          {f.runner && <span className="fraco"> · runner {f.runner}</span>}
        </div>
        <div className="fraco pequeno" style={{ marginTop: 2 }}>{f.projeto_caminho}{f.repo_papel ? ` · seu repositório de ${f.repo_papel}` : ""}</div>
        {a && <div className="esteira-analise">
          <div className="pequeno"><b>Análise ✦</b> <span className="fraco">({a.origem === "auto" ? "automática" : "pedida por você"}, certeza {a.confianca}{Number(a.custo_usd) ? `, US$ ${Number(a.custo_usd).toFixed(3)}` : ""})</span></div>
          <div className="pequeno" style={{ marginTop: 4 }}><b>Causa:</b> {a.causa}</div>
          <div className="pequeno" style={{ marginTop: 4 }}><b>Correção:</b> {a.correcao}{a.repo_sugerido ? <> <span className="fraco">· no seu repositório</span> <span className="dado">{a.repo_sugerido}</span></> : null}</div>
        </div>}
        {classe !== "infra" && <details style={{ marginTop: 6 }} open={classe === "aplicacao"}>
          <summary>texto para {f.disparado_por ? `@${f.disparado_por}` : "quem disparou"}{a?.mensagem ? " (escrito pela análise)" : " (modelo pronto, sem IA)"}</summary>
          <pre className="cmd" style={{ fontFamily: "var(--rotulo)", whiteSpace: "pre-wrap" }}>{texto}</pre>
          <Copiar texto={texto} rotulo="copiar texto" />
          <span className="fraco pequeno"> O Atlas não manda: você cola onde preferir.</span>
        </details>}
        <div className="botoes-inline" style={{ marginTop: 8 }}>
          {f.job_url && <a className="pilula contorno" href={f.job_url} target="_blank" rel="noreferrer">abrir o job</a>}
          {f.pipeline_url && <a className="pilula contorno" href={f.pipeline_url} target="_blank" rel="noreferrer">pipeline</a>}
          <button className="pilula contorno" onClick={() => setLog(!log)}>{log ? "esconder log" : "fim do log"}</button>
          {!a && <button className="pilula contorno" style={{ ["--cor" as any]: COR.saude }} disabled={analisando} onClick={analisar}>{analisando ? "analisando…" : "analisar com IA"}</button>}
          <button className="pilula contorno" style={{ ["--cor" as any]: COR.missao }} onClick={() => setDespachar(!despachar)}>{despachar ? "fechar" : t("missoes.despachar.botao")}</button>
          {f.status === "aberta" ? <button className="pilula contorno" onClick={() => mudar("ignorar")}>ignorar</button> : <button className="pilula contorno" onClick={() => mudar("reabrir")}>reabrir</button>}
        </div>
        {msg && <div className="aviso erro">{msg}</div>}
        {log && <FimDoLog id={f.id} />}
        {despachar && <div style={{ marginTop: 8 }}><Despachar contexto={{ tipo: "pipeline", ref: String(f.id) }} aoCriar={(id) => { location.hash = `missao-${id}`; }}
          pronta={classe === "infra"
            ? { titulo: `Corrigir esteira: ${nomeCurto(f.projeto_caminho)} · ${f.job_nome ?? "pipeline"}`.slice(0, 140), autonomia: "plano",
                resumo: "Falha de infra: confirmar a causa, e propor a correção por MR no meu repositório de infra (eu aprovo o plano e o MR).",
                pedido: "Esta falha de pipeline parece de infraestrutura. Confirme a causa com evidência (log, runner, disco, registry, rede). Se a correção mora num dos meus repositórios de infra, leia os arquivos com repo_arquivo e proponha o MR com esteira_propor_mr (arquivo inteiro corrigido). Se não for por código, diga o que fazer e quem deve fazer." }
            : { titulo: `Pipeline: ${nomeCurto(f.projeto_caminho)} · ${f.job_nome ?? "pipeline"}`.slice(0, 140), autonomia: "leitura",
                resumo: "Analisar a falha: causa com evidência do log, se é infra ou aplicação, a correção e o texto para quem disparou.",
                pedido: "Analise esta falha de pipeline a partir do contexto: causa com evidência do log, se é de infraestrutura ou da aplicação, a correção sugerida (e em qual dos meus repositórios ela mora, se for de infra) e o texto curto para quem disparou, se for da aplicação." }} /></div>}
      </div>}
    </div>
  );
}

export function Esteira({ abrir }: { abrir?: string | null } = {}) {
  const [status, setStatus] = useState<"aberta" | "todas">("aberta");
  const [classe, setClasse] = useState<"" | "infra" | "aplicacao" | "indefinida">("");
  const d = useDados(() => core(`/esteira/falhas?status=${status}&dias=7`), 60000, [status]);
  const falhas: FalhaResumo[] = d.dados?.falhas ?? [];
  const grupos = useMemo(() => agruparFalhas(falhas.filter((f) => !classe || classeFinal(f) === classe)), [falhas, classe]);
  const total = (c: string) => falhas.filter((f) => f.status === "aberta" && classeFinal(f) === c).length;
  const ia = d.dados?.ia;
  const v = d.dados?.vigia;
  const alvo = abrir?.startsWith("ci-") ? Number(abrir.slice(3)) : null;
  const sob = useDados<any>(() => sobre(), 0);
  const semSquads = !v?.projetos;
  return (
    <div className="grade">
      {sob.dados?.repositorio && <LarguraDaSecao.Provider value="c12"><PainelCi /></LarguraDaSecao.Provider>}
      {sob.dados?.repositorio && semSquads && <p className="c12 pequeno fraco">Este é o CI do repositório do pacote. {t("esteira.repo-do-pacote")} <a href="#configuracao">Configuração › Squads e Repositórios</a>.</p>}
      <Painel titulo="Esteira" cor={COR.saude} classe="c12" acoes={<a className="pilula contorno" href="#configuracao">squads e repositórios</a>}>
        <div className="esteira-topo">
          <span><b style={{ color: "var(--alerta)" }}>{total("infra")}</b> de infra</span>
          <span><b style={{ color: "var(--comms)" }}>{total("aplicacao")}</b> de aplicação</span>
          <span><b>{total("indefinida")}</b> a definir</span>
          {ia && <span className="fraco pequeno" title="Análise por IA: na 1ª vez de cada falha (projeto, job e assinatura); repetição reaproveita">IA {ia.ia_automatica ? "automática" : "só pelo botão"} · US$ {Number(ia.gasto_hoje).toFixed(2)} de {Number(ia.teto_diario_usd).toFixed(2)} hoje</span>}
          <span className="fraco pequeno">{v?.ultima ? `vigia leu ${v.projetos} projeto(s), última leitura ${desde(v.ultima)}${v.com_erro ? `, ${v.com_erro} com erro` : ""}` : t("esteira.vigia-parado")}</span>
        </div>
        <div className="filtros botoes-inline filtros-rolam" style={{ marginTop: 8 }}>
          {(["", "infra", "aplicacao", "indefinida"] as const).map((c) => <button key={c} className={`pilula ${classe === c ? "" : "contorno"}`} onClick={() => setClasse(c)}>{c ? ROTULO_CLASSE[c] : "todas"}</button>)}
          <span className="empurra" />
          <button className={`pilula ${status === "aberta" ? "" : "contorno"}`} onClick={() => setStatus("aberta")}>abertas</button>
          <button className={`pilula ${status === "todas" ? "" : "contorno"}`} onClick={() => setStatus("todas")}>últimos 7 dias</button>
        </div>
        {d.erro && <div className="aviso erro">{d.erro}</div>}
      </Painel>
      {grupos.map((g) => (
        <Painel key={g.chave} titulo={g.nome} cor={g.infra ? COR.alerta : COR.comms} classe="c12"
          acoes={<span className="fraco pequeno">{[g.infra && `${g.infra} infra`, g.aplicacao && `${g.aplicacao} aplicação`, g.indefinida && `${g.indefinida} a definir`].filter(Boolean).join(" · ")}</span>}>
          {g.itens.map((f) => <LinhaFalha key={f.id} f={f} aoMudar={d.recarregar} destacar={alvo === f.id} />)}
        </Painel>
      ))}
      {d.dados && !grupos.length && <Painel titulo="Nada quebrado" cor={COR.saude} classe="c12"><div className="vazio">{falhas.length ? "Nenhuma falha neste filtro." : "Nenhuma falha de pipeline aberta nas squads e repositórios vigiados."}</div></Painel>}
    </div>
  );
}
