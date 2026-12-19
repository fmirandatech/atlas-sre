/**
 * Ponte: visão geral. Frota numa barra no topo, o mapa estelar em largura total e, abaixo,
 * os painéis satélite (missões, alertas, comunicações, saúde, transmissão) filtrados pelo
 * nível em que o mapa está: no universo, tudo; numa galáxia, só o ambiente; num cluster, só ele.
 */
import { PrimeirosPassos } from "../PrimeirosPassos.tsx";
import { Iniciativas } from "../Iniciativas.tsx";
import { useCallback, useEffect, useMemo, useState, lazy, Suspense, Children, isValidElement, type ReactNode } from "react";
import { ponteEfetiva, paineisDoRepositorio, largurasVisiveis } from "../paineis.ts";
import { PainelPrs, PainelCi, PainelSprint } from "../PaineisRepo.tsx";
import { PainelEntregas, PainelCarga } from "../Entregas.tsx";
import { usePreferencias, EditarPonte } from "../EditarPonte.tsx";
import { agruparFalhas, nomeCurto, ROTULO_CLASSE, classeFinal } from "../esteira-logica.ts";
import { core, web, webSe, sobre, useDados, useTransmissao, type Evento } from "../api.ts";
import { LarguraDaSecao, AvisarVazio, SeVazia, Painel, Lampada, Segmentos, COR, desde, hora, ROTULO_ESTADO_MISSAO, ROTULO_SEV, EtiquetaAmbiente, ambienteDoCaso } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { Aprovacao } from "./Missao.tsx";
import { contextoDoNivel, noContexto, type Nivel } from "../mapa/contexto.ts";
import type { Modo } from "../mapa/organizar.ts";
import { faixaDaLargura, type Faixa } from "../layout-logica.ts";

// Three.js só baixa quando a Ponte abre.
const MapaEstelar = lazy(() => import("../mapa/MapaEstelar.tsx"));

const ORDEM_SEV: Record<string, number> = { crit: 0, warn: 1, "no-data": 2, ok: 3 };
const lampadaSev = (s: string) => (s === "crit" ? "crit" : s === "warn" ? "atencao" : s === "ok" ? "ok" : "fila");

/** Um bloco da Ponte, identificado pelo painel do catálogo. */
function Secao({ children }: { id: string; children: ReactNode }) { return <>{children}</>; }
/** Os painéis de meia largura: lado a lado quando vizinhos na ordem da pessoa; sozinhos, a linha inteira. */
const MEIA = new Set(["missoes", "alertas", "comunicacoes", "prs-revisar", "prs-meus", "prs-parados", "ci", "sprint", "carga"]);

/** A faixa de largura da janela (tel, tab, mesa, larga, ultra), atualizada quando ela muda de tamanho. */
function useFaixa(): Faixa {
  const [faixa, setFaixa] = useState<Faixa>(() => faixaDaLargura(innerWidth));
  useEffect(() => {
    const medir = () => setFaixa(faixaDaLargura(innerWidth));
    addEventListener("resize", medir);
    return () => removeEventListener("resize", medir);
  }, []);
  return faixa;
}

/**
 * Os blocos na ordem da pessoa, só os escolhidos, cada um com a largura que os vizinhos permitem
 * na faixa atual: uma coluna no celular, pares no tablet, até 3 no PC e até 4 no ultrawide.
 */
function Ordenar({ ordem, children }: { ordem: string[]; children: ReactNode }) {
  const faixa = useFaixa();
  const filhos = Children.toArray(children).filter(isValidElement) as any[];
  const [vazios, setVazios] = useState<Set<string>>(new Set());
  // Um avisador por seção, estável entre renderizações (o painel chama ao mudar entre vazio e com conteúdo).
  const avisadores = useMemo(() => new Map<string, (v: boolean) => void>(), []);
  const avisador = (id: string) => {
    if (!avisadores.has(id)) avisadores.set(id, (v) => setVazios((s) => (s.has(id) === v ? s : (() => { const n = new Set(s); if (v) n.add(id); else n.delete(id); return n; })())));
    return avisadores.get(id)!;
  };
  const l = largurasVisiveis(ordem, MEIA, vazios, faixa);
  return <>{ordem.map((id) => { const f = filhos.find((x) => x.props.id === id); return f ? (
    <AvisarVazio.Provider key={id} value={avisador(id)}><LarguraDaSecao.Provider value={l[id] ?? null}>{f}</LarguraDaSecao.Provider></AvisarVazio.Provider>) : null; })}</>;
}

export function Ponte() {
  const { pref, salvarPonte } = usePreferencias();
  const [editando, setEditando] = useState(false);
  const est = useDados(() => core("/estacoes"), 30000);
  const mis = useDados(() => core("/missoes"), 10000);
  const apr = useDados(() => core("/aprovacoes"), 6000);
  const ago = useDados(() => webSe("casos", "/api/agora"), 60000);
  const gra = useDados(() => webSe("grafana", "/api/grafana/alertas"), 60000);
  const inf = useDados(() => web("/api/infra"), 120000);
  const fre = useDados(() => webSe("frentes", "/api/frentes"), 300000);
  const sob = useDados(() => sobre(), 0);
  const cha = useDados(async () => ((await sobre()).recursos ?? []).includes("chamados") ? core("/chamados/meus") : null, 300000);
  const temFrentes = (sob.dados?.recursos ?? []).includes("frentes");
  const temEsteira = (sob.dados?.recursos ?? []).includes("esteira");
  const est2 = useDados(async () => ((await sobre()).recursos ?? []).includes("esteira") ? core("/esteira/falhas?status=aberta&dias=7") : null, 60000);
  const gruposEsteira = useMemo(() => agruparFalhas(est2.dados?.falhas ?? []), [est2.dados]);
  const [eventos, setEventos] = useState<Evento[]>([]);
  useTransmissao(null, (e) => setEventos((l) => [e, ...l].slice(0, 60)));

  // Nível do mapa -> contexto dos painéis.
  const [nivel, setNivel] = useState<{ nivel: Nivel; modo: Modo }>({ nivel: { tipo: "universo" }, modo: "ambiente" });
  const [pedirUniverso, setPedirUniverso] = useState(0);
  const aoMudar = useCallback((n: Nivel, m: Modo) => setNivel({ nivel: n, modo: m }), []);

  const casos: any[] = ago.dados?.casos ?? [];
  const casoPorId = useMemo(() => new Map(casos.map((c) => [String(c.id), c])), [casos]);
  /** Texto pelo qual uma missão se liga ao mapa: o caso de origem (cluster/host), a referência e o título. */
  const refDaMissao = (m: any) => {
    const caso = m.contexto_tipo === "caso" ? casoPorId.get(String(m.contexto_ref)) : null;
    return [caso?.cluster, caso?.hostname, caso?.titulo, m.contexto_ref, m.titulo].filter(Boolean).join(" ");
  };

  const todasMissoes: any[] = mis.dados ?? [];
  const ativas = todasMissoes.filter((m) => ["fila", "rodando", "aguardando"].includes(m.estado));
  const clustersInfra: any[] = inf.dados?.clusters ?? [];
  // Chave estável: o mapa só refaz os astros quando o conteúdo muda, não a cada consulta.
  const astrosChave = JSON.stringify(clustersInfra.map((c: any) => [c.cluster, c.pior, c.total, c.com_telemetria, (c.hosts ?? []).map((h: any) => h.hostname + h.pior).join()]));
  const satelitesBrutos = ativas.map((m) => ({ id: m.id, titulo: m.titulo, estado: m.estado, contexto_ref: refDaMissao(m) }));
  const missoesChave = JSON.stringify(satelitesBrutos);
  const astros = useMemo(() => clustersInfra, [astrosChave]);
  const satelites = useMemo(() => satelitesBrutos, [missoesChave]);

  const ctx = useMemo(() => contextoDoNivel(nivel.nivel, astros, nivel.modo), [nivel, astros]);
  const emCtx = ctx.tipo !== "universo";
  const sufixo = emCtx ? ` · ${ctx.trilha.join(" › ")}` : "";

  // ---- painéis filtrados -------------------------------------------------------------
  const missoesCtx = ativas.filter((m) => noContexto(ctx, { texto: refDaMissao(m) }));
  const meusChamados: any[] = (cha.dados?.chamados ?? []).filter((c: any) => noContexto(ctx, { texto: `${c.key} ${c.titulo}` }));
  const meusComigo = meusChamados.filter((c) => c.bola.com === "comigo").length;
  const idsMissoesCtx = new Set(todasMissoes.filter((m) => noContexto(ctx, { texto: refDaMissao(m) })).map((m) => String(m.id)));

  // Alertas do Grafana disparando, no contexto do mapa (cluster do Grafana ou alvo das ocorrências).
  const grafanaCtx: any[] = (gra.dados?.alertas ?? []).filter((a: any) => a.status === "disparando" && (!emCtx
    ? a.severidade === "critica"
    : noContexto(ctx, { cluster: a.cluster, texto: `${a.cluster} ${a.dados.nome} ${a.dados.ocorrencias.map((o: any) => o.alvo).join(" ")}` })));

  const alertas = emCtx
    ? casos.filter((c) => noContexto(ctx, { cluster: c.cluster, hostname: c.hostname, texto: c.titulo }))
        .sort((a, b) => (ORDEM_SEV[a.severity] ?? 9) - (ORDEM_SEV[b.severity] ?? 9))
    : casos.filter((c) => c.severity === "crit" || c.tipo === "chamado");

  const sintese = fre.dados?.run?.sintese;
  const frentesDados: any[] = fre.dados?.run?.dados?.frentes ?? [];
  const cobrancas: any[] = sintese?.cobrancas ?? [];
  const textoFrente = (f: any) => [f.id, f.titulo, f.bola?.motivo, ...(sintese?.frentes ?? []).filter((s: any) => s.id === f.id).map((s: any) => `${s.estado} ${s.proximo_passo}`)].join(" ");
  const frentesCtx = frentesDados.filter((f) => noContexto(ctx, { texto: textoFrente(f) }));
  const cobrancasCtx = cobrancas.filter((c) => c.vale_cobrar && noContexto(ctx, { texto: `${c.id} ${c.porque} ${c.rascunho}` }));

  const saude = emCtx ? astros.filter((c: any) => ctx.clusters.has(c.cluster)) : astros.filter((c: any) => c.com_telemetria > 0);
  const transmissao = (emCtx ? eventos.filter((e) => idsMissoesCtx.has(String(e.missao_id))) : eventos).slice(0, 10);

  // ---- a Ponte de cada pessoa (plano 9A): o papel escolhe a ordem; só aparece o que tem fonte aqui ----
  const disponiveis = new Set<string>([
    ...((est.dados ?? []).length ? ["frota"] : []),
    ...(clustersInfra.length ? ["astrometria", "saude"] : []),
    ...(casos.length || (gra.dados?.alertas ?? []).length || (sob.dados?.recursos ?? []).some((r: string) => r === "grafana" || r === "casos") ? ["alertas"] : []),
    ...(temFrentes ? ["comunicacoes"] : []),
    ...(temEsteira ? ["esteira"] : []),
    ...paineisDoRepositorio(sob.dados?.repositorio),
  ]);
  const ordem = ponteEfetiva(pref.funcao, pref.ponte, disponiveis);
  const lado = ["missoes", "alertas", "comunicacoes"].filter((x) => ordem.includes(x)).length;
  const largura = lado >= 3 ? "c4" : lado === 2 ? "c6" : "c12";

  return (
    <div className="grade">
      {editando && <EditarPonte ponte={pref.ponte} disponiveis={disponiveis} funcao={pref.funcao} funcaoGeral={pref.funcao_geral} doPacote={pref.do_pacote} aoSalvar={salvarPonte} aoFechar={() => setEditando(false)} />}
      <Ordenar ordem={ordem}>
      <Secao id="primeiros-passos">
      <PrimeirosPassos />
      </Secao>
      <Secao id="iniciativas">
      <Iniciativas />
      </Secao>
      <Secao id="aguardando">
      <SeVazia vazio={!(apr.dados ?? []).length} />
      <Painel titulo="Aguardando você" cor={COR.alerta} classe="c12" style={(apr.dados ?? []).length ? {} : { display: "none" }}>
        {(apr.dados ?? []).map((a: any) => <Aprovacao key={a.id} a={a} aoDecidir={apr.recarregar} />)}
      </Painel>
      </Secao>

      <Secao id="entregas"><PainelEntregas /></Secao>
      <Secao id="carga"><PainelCarga /></Secao>
      <Secao id="prs-parados"><PainelPrs de="parados" /></Secao>
      <Secao id="prs-revisar"><PainelPrs de="revisar" /></Secao>
      <Secao id="prs-meus"><PainelPrs de="meus" /></Secao>
      <Secao id="ci"><PainelCi /></Secao>
      <Secao id="sprint"><PainelSprint /></Secao>

      <Secao id="frota">
      <Painel titulo={t("paineis.frota.nome")} cor={COR.frota} classe="c12 painel-frota" acoes={<a className="pilula contorno" href="#frota" style={{ ["--cor" as any]: COR.frota, textDecoration: "none" }}>abrir</a>}>
        <div className="frota-barra">
          {(est.dados ?? []).map((e: any) => (
            <a key={e.id} href="#frota" className="frota-item" title={`${e.nome}: ${e.estado} · próxima ${desde(e.proxima)}`}>
              <Lampada estado={e.estado === "no ar" ? "ok" : e.estado} titulo={e.estado} />
              <span className="nome">{e.nome}</span>
              <span className="fraco pequeno">{e.estado === "no ar" ? desde(e.proxima) : e.estado}</span>
            </a>
          ))}
          {est.erro && <div className="aviso erro">{t("ponte.frota.indisponivel", { erro: est.erro })}</div>}
        </div>
      </Painel>
      </Secao>

      <Secao id="astrometria">
      <Painel titulo={t("paineis.astrometria.nome")} cor={COR.saude} classe="c12 painel-mapa" acoes={<span className="fraco pequeno dica-mapa">{t("ponte.mapa.dica")}</span>}>
        <Suspense fallback={<div className="mapa-estelar carregando">carregando o mapa…</div>}>
          <MapaEstelar clusters={astros} missoes={satelites} aoMudar={aoMudar} universo={pedirUniverso} />
        </Suspense>
      </Painel>

      <div className={`c12 contexto-faixa ${emCtx ? "ativo" : ""}`} aria-live="polite">
        <span className="rotulo">contexto</span>
        <span className="onde">{emCtx ? ctx.trilha.join(" › ") : "todo o parque"}</span>
        {emCtx && <span className="fraco pequeno">{ctx.clusters.size} cluster{ctx.clusters.size > 1 ? "s" : ""} · {ctx.hosts.size} hosts</span>}
        {emCtx && <button className="pilula contorno" onClick={() => { setPedirUniverso((n) => n + 1); }}>ver tudo</button>}
      </div>
      </Secao>

      <Secao id="missoes">
      <Painel titulo={`Missões${sufixo}`} cor={COR.missao} classe={largura} acoes={<a className="pilula" href="#missoes" style={{ ["--cor" as any]: COR.missao, textDecoration: "none" }}>{t("ponte.missoes.despachar")}</a>}>
        {cha.dados && <a href="#missoes" className="linha-lista" style={{ textDecoration: "none", color: "inherit" }}>
          <Lampada estado={meusComigo ? "aguardando" : "ok"} />
          <div className="meio"><div className="titulo">{meusChamados.length} chamado{meusChamados.length === 1 ? "" : "s"} em seu nome{emCtx ? " aqui" : ""}</div>
            <div className="fraco pequeno">{t("ponte.missoes.comigo", { n: meusComigo })}</div></div>
        </a>}
        {missoesCtx.length ? missoesCtx.map((m: any) => (
          <a key={m.id} href={`#missao-${m.id}`} className="linha-lista" style={{ textDecoration: "none", color: "inherit" }}>
            <Lampada estado={m.estado} />
            <div className="meio"><div className="titulo">{m.titulo}</div><div className="fraco pequeno">{m.agente} · {ROTULO_ESTADO_MISSAO[m.estado]} · {desde(m.criada_em)}</div></div>
          </a>
        )) : <div className="vazio">{emCtx ? (ativas.length ? `Nenhuma das ${ativas.length} missões em andamento é sobre este contexto.` : "Nenhuma missão em andamento.") : t("ponte.missoes.vazio")}</div>}
      </Painel>
      </Secao>

      <Secao id="alertas">
      <Painel titulo={`Alertas${sufixo}`} cor={COR.alerta} classe={largura} acoes={<a className="pilula contorno" href="#alertas" style={{ ["--cor" as any]: COR.alerta, textDecoration: "none" }}>abrir</a>}>
        {emCtx && alertas.length > 0 && <div className="fraco pequeno" style={{ marginBottom: 4 }}>{alertas.length} caso{alertas.length > 1 ? "s" : ""} aberto{alertas.length > 1 ? "s" : ""} aqui, os piores primeiro</div>}
        {alertas.length ? alertas.slice(0, 5).map((c: any) => (
          <a key={c.id} className="linha-lista clicavel" href={`#alertas?abrir=${encodeURIComponent(`caso-${c.id}`)}`} title="abrir este alerta">
            <Lampada estado={c.severity === "crit" ? "crit" : "atencao"} />
            <div className="meio"><div className="titulo">{c.titulo}</div><div className="fraco pequeno" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>{ROTULO_SEV[c.severity] ?? c.severity} <EtiquetaAmbiente amb={ambienteDoCaso(c)} protegido={c.classe === "protegido"} />{c.pacote?.resumo ? ` ${c.pacote.resumo.slice(0, 110)}…` : ""}</div></div>
          </a>
        )) : !grafanaCtx.length && <div className="vazio">{emCtx ? "Nenhum caso aberto neste contexto." : "Nada crítico agora."}</div>}
        {grafanaCtx.length > 0 && <>
          <div className="fraco pequeno" style={{ margin: "6px 0 2px" }}>Grafana: {grafanaCtx.length} alerta{grafanaCtx.length > 1 ? "s" : ""} {emCtx ? "disparando aqui" : "crítico" + (grafanaCtx.length > 1 ? "s" : "") + " disparando"}</div>
          {grafanaCtx.slice(0, 4).map((a: any) => (
            <a key={a.chave} className="linha-lista clicavel" href={`#alertas?abrir=${encodeURIComponent(`gf-${a.chave}`)}`} title="abrir este alerta">
              <Lampada estado={a.severidade === "critica" ? "crit" : "atencao"} />
              <div className="meio"><div className="titulo">{a.dados.nome}</div><div className="fraco pequeno" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>{a.dados.ocorrencias.length} ocorrência{a.dados.ocorrencias.length > 1 ? "s" : ""} · {desde(a.desde)} <EtiquetaAmbiente amb={a.ambiente} />{a.chamado_key && <span className="etiqueta">{a.chamado_key}</span>}</div></div>
            </a>
          ))}
        </>}
      </Painel>
      </Secao>

      <Secao id="comunicacoes">
      <Painel titulo={`Comunicações${sufixo}`} cor={COR.comms} classe={largura} style={temFrentes ? {} : { display: "none" }} acoes={<a className="pilula contorno" href="#comunicacoes" style={{ ["--cor" as any]: COR.comms, textDecoration: "none" }}>abrir</a>}>
        {emCtx ? <>
          <div className="fraco pequeno" style={{ marginBottom: 6 }}>{frentesCtx.length} frente(s) citam hosts ou clusters daqui · {cobrancasCtx.length} cobrança(s) valem ser feitas</div>
          {frentesCtx.length ? frentesCtx.slice(0, 5).map((f: any) => (
            <div key={f.id} className="linha-lista">
              <Lampada estado={f.bola?.com === "comigo" ? "aguardando" : "fila"} titulo={f.bola?.com === "comigo" ? "a bola está com você" : "esperando outra pessoa"} />
              <div className="meio"><div className="titulo">{f.id} · {f.titulo}</div><div className="fraco pequeno">{f.bola?.com === "comigo" ? "com você" : `com ${f.bola?.quem ?? "outro time"}`}{f.dias != null ? ` · ${Math.round(Number(f.dias))} dias` : ""}</div></div>
            </div>
          )) : <div className="vazio">Nenhuma frente cita hosts ou clusters deste contexto.</div>}
        </> : <>
          <div className="fraco pequeno" style={{ marginBottom: 6 }}>{cobrancas.filter((c) => c.vale_cobrar).length} cobrança(s) valem ser feitas</div>
          <div className="pequeno">{sintese?.panorama ?? "Frentes ainda não montadas."}</div>
        </>}
      </Painel>
      </Secao>

      <Secao id="esteira">
      {temEsteira && <Painel titulo="Esteira" cor={gruposEsteira.some((g) => g.infra) ? COR.alerta : COR.saude} classe="c12" acoes={<a className="pilula contorno" href="#esteira" style={{ ["--cor" as any]: COR.saude, textDecoration: "none" }}>abrir</a>}>
        {gruposEsteira.length ? <div className="esteira-ponte">
          {gruposEsteira.slice(0, 6).map((g) => (
            <div key={g.chave} className="esteira-ponte-squad">
              <div className="titulo">{g.nome} <span className="fraco pequeno">{[g.infra && `${g.infra} infra`, g.aplicacao && `${g.aplicacao} aplicação`, g.indefinida && `${g.indefinida} a definir`].filter(Boolean).join(" · ")}</span></div>
              {[...g.itens].sort((a, b) => (classeFinal(a) === "infra" ? 0 : 1) - (classeFinal(b) === "infra" ? 0 : 1)).slice(0, 3).map((f) => (
                <a key={f.id} className="linha-lista clicavel" href={`#esteira?abrir=ci-${f.id}`} title="abrir esta falha">
                  <Lampada estado={classeFinal(f) === "infra" ? "crit" : classeFinal(f) === "aplicacao" ? "atencao" : "fila"} titulo={ROTULO_CLASSE[classeFinal(f)]} />
                  <div className="meio"><div className="titulo">{nomeCurto(f.projeto_caminho)} · {f.job_nome ?? "pipeline"}</div><div className="fraco pequeno">{ROTULO_CLASSE[classeFinal(f)]}{f.vezes > 1 ? ` · ${f.vezes}×` : ""} · {desde(f.falhou_em)}</div></div>
                </a>
              ))}
            </div>
          ))}
        </div> : <div className="vazio">{est2.dados?.vigia?.ultima ? "Nenhuma pipeline quebrada nas squads e repositórios vigiados." : t("ponte.esteira.vigia-parado")}</div>}
      </Painel>}
      </Secao>

      <Secao id="saude">
      <Painel titulo={`Saúde dos clusters${sufixo}`} cor={COR.saude} classe="c12">
        {saude.length ? <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 170px), 1fr))", gap: 8 }}>
          {saude.map((c: any) => (
            <div key={c.cluster} style={{ background: "var(--painel-2)", padding: "6px 8px", borderRadius: 6 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}><Lampada estado={lampadaSev(c.pior)} /><span className="dado">{c.cluster}</span></div>
              <Segmentos valor={c.total ? c.com_telemetria / c.total : 0} cor={c.pior === "crit" ? COR.alerta : c.pior === "warn" ? "var(--aguardo)" : COR.saude} />
              <div className="fraco pequeno">{c.com_telemetria ? `${c.com_telemetria}/${c.total} com telemetria` : `sem telemetria · ${c.total} hosts`}{c.workloads_fora ? ` · ${c.workloads_fora} workload fora` : ""}</div>
            </div>
          ))}
        </div> : <div className="vazio">Sem clusters com telemetria.</div>}
      </Painel>
      </Secao>

      <Secao id="transmissao">
      <Painel titulo={`${t("ponte.transmissao.titulo")}${sufixo}`} cor={COR.saude} classe="c12">
        {transmissao.length ? <div className="transmissao">{transmissao.map((e) => (
          <a key={e.id} href={`#missao-${e.missao_id}`} className={`ev ${e.tipo}`} style={{ textDecoration: "none", color: "inherit" }}>
            <span className="quando">{hora(e.em)}</span>
            <span className="o-que">missão {e.missao_id} · {e.agente ?? ""} · {e.tipo}{e.dados?.nome ? ` ${e.dados.nome}` : ""}{e.dados?.texto ? `: ${String(e.dados.texto).slice(0, 140)}` : ""}{e.dados?.para ? ` → ${ROTULO_ESTADO_MISSAO[e.dados.para] ?? e.dados.para}` : ""}</span>
          </a>))}</div>
          : <div className="vazio">{emCtx ? t("ponte.transmissao.vazio-contexto") : t("ponte.transmissao.vazio")}</div>}
      </Painel>
      </Secao>
      </Ordenar>
      <div className="c12 editar-ponte-barra"><button className="pilula contorno" onClick={() => setEditando(true)}>{t("ponte.editar")}</button></div>
    </div>
  );
}

