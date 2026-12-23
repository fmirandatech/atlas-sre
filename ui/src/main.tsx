/**
 * Casca da Ponte: moldura em L, faixa de estações, indicadores de bordo, relógio e
 * letreiro com a transmissão ao vivo. Rota pelo hash (#ponte, #missao-12...).
 * No celular (faixa tel), a faixa lateral vira a barra inferior com 4 atalhos e o "mais".
 * O tema aplicado (tema.ts) escolhe as cores, a moldura, a transição, o relógio e os nomes (t()).
 */
import { rolador } from "./rolagem.ts";
import { Icone } from "./icones.tsx";
import { StrictMode, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { atalhosDaBarra, faixaDaLargura, tecladoAberto, consumirEsc, alturaDeReferencia, CORTES } from "./layout-logica.ts";
import { definirChamados } from "./chamados.ts";
import { definirRegrasDeNome } from "./nomes.ts";
import { usePacotes, SeletorPacote, Sino } from "./pacotes.tsx";
import { FaixaDaVersao, JanelaDaAtualizacao, VersaoNoMenu, useAcompanharVersao } from "./versao.tsx";
import { Tripulacao } from "./Tripulacao.tsx";
import { avisoDoEvento, avisoDoPedido, notificar, tituloComPendentes, pedirNotificacaoNoPrimeiroClique } from "./avisos.ts";
import { Trilha } from "./telas/Trilha.tsx";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "./estilo.css";
import { core, web, webSe, sobre as pedirSobre, useDados, useTransmissao, ouvirAvisos, type Evento } from "./api.ts";
import { COR, hora, dataDeBordo } from "./pecas.tsx";
import { bipe, somLigado, definirSom, aoMudarSom, definirSomDoTema } from "./som.ts";
import { registrarTemas, iniciarTema, aoDefinirSomDoTema, useTema, temaAtual, TEMA_INICIAL } from "./tema.ts";
import { TEMAS_EMBUTIDOS } from "./temas/embutidos.ts";
import { temasGuardadosDoUsuario, escolherTemaAoAbrir } from "./temas-carregar.ts";
import { iniciarMovimento, movimentoAtual, trocarComContinuidade } from "./movimento.ts";
import { Fundo } from "./fundo/Fundo.tsx";
import { NumeroQueConta } from "./NumeroQueConta.tsx";
import { t, nomeDaEstacao } from "./vocabulario.ts";
import { Ponte } from "./telas/Ponte.tsx";
import { Frota } from "./telas/Frota.tsx";
import { Missoes } from "./telas/Missoes.tsx";
import { Missao } from "./telas/Missao.tsx";
import { Alertas } from "./telas/Alertas.tsx";
import { Comunicacoes } from "./telas/Comunicacoes.tsx";
import { Executor } from "./telas/Executor.tsx";
import { Registros } from "./telas/Registros.tsx";
import { Diario } from "./telas/Diario.tsx";
import { Host } from "./telas/Host.tsx";
import { Configuracao } from "./telas/Configuracao.tsx";
import { Encaminhamentos } from "./telas/Encaminhamentos.tsx";
import { Esteira } from "./telas/Esteira.tsx";
import { EstacaoTripulacao } from "./telas/EstacaoTripulacao.tsx";
import { rotaNova } from "./config-abas.ts";

// O tema entra antes do primeiro desenho: o último aplicado neste navegador, ou o inicial.
registrarTemas(Object.values(TEMAS_EMBUTIDOS));
registrarTemas(temasGuardadosDoUsuario());
aoDefinirSomDoTema(definirSomDoTema);
iniciarTema(TEMA_INICIAL);
// Depois: a escolha da conta (ou deste navegador), o padrão da instalação e os temas do usuário.
void escolherTemaAoAbrir();
// O movimento lê o tema, o "reduzir movimento" do sistema e o interruptor da pessoa (movimento.ts).
iniciarMovimento();

// O nome de cada estação vem do vocabulário do tema (chave estacao.<id>), na hora de desenhar.
const ESTACOES = [
  { id: "ponte", cor: COR.frota },
  { id: "frota", cor: COR.frota, requer: "frota" },
  { id: "missoes", cor: COR.missao },
  { id: "tripulacao", cor: COR.missao },
  { id: "alertas", cor: COR.alerta, requer: "alertas" },
  { id: "esteira", cor: COR.saude, requer: "esteira" },
  { id: "comunicacoes", cor: COR.comms, requer: "frentes" },
  { id: "executor", cor: COR.saude, requer: "executor" },
  { id: "encaminhamentos", cor: COR.comms, requer: "encaminhamentos" },
  { id: "diario", cor: COR.comms, requer: "diario" },
  { id: "registros", cor: COR.comms, requer: "briefing" },
  { id: "trilha", cor: COR.comms },
  { id: "configuracao", cor: COR.frota },
] as Array<{ id: string; cor: string; requer?: string }>;

/** As estações com o nome no vocabulário do tema aplicado. */
const estacoesComNome = (): Estacao[] => ESTACOES.map((e) => ({ ...e, nome: nomeDaEstacao(e.id) }));

function rotaAtual() {
  const r = location.hash.replace(/^#/, "") || "ponte";
  const nova = rotaNova(r);
  if (nova) history.replaceState(null, "", `#${nova}`);
  return nova ?? r;
}

/** Nome e cor do destino de uma rota, para a transição. */
function destinoDa(rota: string): { nome: string; cor: string } {
  if (rota.startsWith("missao-")) return { nome: t("casca.transicao.missao", { n: rota.slice(7) }), cor: COR.missao };
  if (rota.startsWith("host-")) return { nome: t("casca.transicao.host", { nome: rota.slice(5) }), cor: COR.saude };
  const e = ESTACOES.find((x) => x.id === rota.split("?")[0]);
  return e ? { nome: nomeDaEstacao(e.id), cor: e.cor } : { nome: nomeDaEstacao("ponte"), cor: COR.frota };
}

/**
 * Transição entre estações, no estilo de um computador de bordo: barras coloridas varrem a
 * área de conteúdo com a cor do destino, o computador anuncia "acessando" e a tela nova se
 * materializa painel a painel. Até 350 ms; não existe no celular e some com
 * prefers-reduced-motion. É a transição "varredura" do tema; "suave" e "nenhuma" são só CSS.
 */
function Transicao({ alvo }: { alvo: { n: number; nome: string; cor: string } | null }) {
  if (!alvo) return null;
  const codigo = `${String(alvo.n).padStart(2, "0")}-${(alvo.nome.length * 37 + alvo.n * 113) % 9000 + 1000}`;
  return (
    <div key={alvo.n} className="transicao" style={{ ["--cor" as any]: alvo.cor }} aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} className={`barra b${i}`} style={{ ["--i" as any]: i }} />)}
      <div className="anuncio">
        <span className="rotulo">{t("casca.transicao.anuncio")}</span>
        <span className="destino">{alvo.nome}</span>
        <span className="codigo">{t("casca.transicao.codigo", { codigo })}</span>
      </div>
      <div className="varredura" />
    </div>
  );
}

/** Liga/desliga os bipes do computador de bordo. */
function BotaoSom() {
  const [ligado, setLigado] = useState(somLigado());
  useEffect(() => aoMudarSom(setLigado), []);
  // No conjunto de ícones "linha" (tema padrão), o alto-falante desenhado; nos outros, o desenho em texto de sempre.
  const linha = useTema()?.icones === "linha";
  return (
    <button className={`botao-som ${ligado ? "ligado" : ""}`} onClick={() => definirSom(!ligado)}
      aria-pressed={ligado} title={ligado ? "Bipes ligados: clique para silenciar" : "Bipes desligados: clique para ligar"}>
      {linha ? <Icone id={ligado ? "som" : "mudo"} tamanho={26} /> : <span className="icone" aria-hidden="true">{ligado ? "◖))" : "◖ ×"}</span>}{ligado ? "som" : "mudo"}
    </button>
  );
}

/** Relógio: "bordo" mostra a data juliana do ano + hora; "comum", a data do calendário + hora. No fuso local. */
function Relogio() {
  const [agora, setAgora] = useState(new Date());
  const forma = useTema()?.formas.relogio ?? "bordo";
  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 1000); return () => clearInterval(t); }, []);
  const hora = agora.toLocaleTimeString("pt-BR");
  return <div className="relogio">{forma === "bordo"
    ? t("casca.relogio.bordo", { data: dataDeBordo(agora), hora })
    : t("casca.relogio.comum", { data: agora.toLocaleDateString("pt-BR"), hora })}</div>;
}

/**
 * Altura visível da tela em --vv-altura (no :root), a partir do visualViewport: com o teclado
 * do celular aberto, a Ponte encolhe junto e o campo em foco não fica coberto. Multiplica pela
 * escala do gesto de pinça, para ampliar com dois dedos não encolher a Ponte.
 */
function useAlturaVisivel() {
  // Altura do cabeçalho em --altura-topo: no celular ele fica preso no topo, e o que gruda no conteúdo
  // (cabeçalho do dia, barra do leitor) gruda logo abaixo dele.
  useEffect(() => {
    const topo = document.querySelector(".barra-alta");
    if (!topo || typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver(() => document.documentElement.style.setProperty("--altura-topo", `${Math.round(topo.getBoundingClientRect().height)}px`));
    obs.observe(topo);
    return () => obs.disconnect();
  }, []);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let ref: { largura: number; altura: number } | null = null;
    const aplicar = () => {
      const visivel = vv.height * (vv.scale || 1);
      document.documentElement.style.setProperty("--vv-altura", `${Math.round(visivel)}px`);
      // Teclado aberto: a barra de baixo some, para sobrar altura para o campo em foco. A referência é a
      // maior altura vista nesta largura (no Android a janela encolhe junto com o teclado).
      ref = alturaDeReferencia(ref, window.innerWidth, Math.max(visivel, window.innerHeight));
      document.documentElement.classList.toggle("teclado-aberto", tecladoAberto(visivel, ref.altura));
    };
    aplicar();
    vv.addEventListener("resize", aplicar);
    return () => vv.removeEventListener("resize", aplicar);
  }, []);
}

type Estacao = { id: string; nome: string; cor: string; requer?: string };

/** Contadores de bordo: no topo, do tab em diante; no celular, dentro da folha "mais". */
function Indicadores({ est, noAr, rodando, pendentes, criticos, irPendentes }: { est: any[] | null; noAr: number; rodando: number; pendentes: number; criticos: number; irPendentes: string }) {
  return (
    <>
      <div className="indicador" style={{ borderLeftColor: "var(--frota)" }}><div className="n">{est ? <><NumeroQueConta valor={noAr} />/<NumeroQueConta valor={est.length} /></> : "-"}</div><div className="r">{t("casca.indicador.frota")}</div></div>
      <div className={`indicador ${rodando ? "pulsando" : ""}`} style={{ borderLeftColor: "var(--missao)" }}><div className="n"><NumeroQueConta valor={rodando} /></div><div className="r">missões rodando</div></div>
      <a href={irPendentes} style={{ textDecoration: "none", color: "inherit" }}>
        <div className={`indicador ${pendentes ? "atencao" : ""}`}><div className="n"><NumeroQueConta valor={pendentes} /></div><div className="r">aguardando você</div></div>
      </a>
      <a href="#alertas" style={{ textDecoration: "none", color: "inherit" }}>
        <div className={`indicador ${criticos ? "alarme" : ""}`}><div className="n"><NumeroQueConta valor={criticos} /></div><div className="r">alertas críticos</div></div>
      </a>
    </>
  );
}

/** Folha "mais" do celular: sobe de baixo com todas as estações liberadas, os contadores, o relógio e o som. */
function FolhaMais({ estacoes, ativa, contador, fechar, children }: { estacoes: Estacao[]; ativa: string; contador: (id: string) => number; fechar: () => void; children: ReactNode }) {
  const fecharBtn = useRef<HTMLButtonElement>(null);
  const folha = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fecharBtn.current?.focus();
    // Em captura: o Esc fecha a folha e não chega às teclas da página (interromper a missão, o mapa).
    const tecla = (e: KeyboardEvent) => {
      if (consumirEsc(e)) { fechar(); return; }
      // Foco preso na folha (aria-modal): Tab e Shift+Tab dão a volta dentro dela.
      if (e.key !== "Tab") return;
      const itens = [...(folha.current?.querySelectorAll<HTMLElement>("button, a[href], input, select, [tabindex]:not([tabindex='-1'])") ?? [])];
      if (!itens.length) return;
      const [primeiro, ultimo] = [itens[0], itens[itens.length - 1]];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    document.addEventListener("keydown", tecla, true);
    return () => document.removeEventListener("keydown", tecla, true);
  }, [fechar]);
  return (
    <div className="folha-fundo" onClick={fechar}>
      <div ref={folha} className="folha" role="dialog" aria-modal="true" aria-label={t("casca.folha.aria")} onClick={(e) => e.stopPropagation()}>
        <div className="folha-alca" aria-hidden="true" />
        <div className="folha-cab">
          <h2>{t("casca.folha.titulo")}</h2>
          <button ref={fecharBtn} className="pilula contorno" onClick={fechar}>fechar</button>
        </div>
        <nav className="folha-estacoes" aria-label={t("casca.folha.aria")}>
          {estacoes.map((e) => (
            <button key={e.id} className={`estacao-btn ${ativa === e.id ? "ativa" : ""}`} style={{ ["--cor" as any]: e.cor }}
              aria-current={ativa === e.id ? "page" : undefined} onClick={() => { location.hash = e.id; fechar(); }}>
              {contador(e.id) > 0 && <span className="contador">{contador(e.id)}</span>}
              <Icone id={e.id} tamanho={18} classe="icone-folha" />
              {e.nome}
            </button>
          ))}
        </nav>
        {children}
      </div>
    </div>
  );
}

function App() {
  useAlturaVisivel();
  // Redesenha a casca quando o tema muda (nomes, relógio, transição).
  useTema();
  const [rota, setRota] = useState(rotaAtual());
  const [maisAberto, setMaisAberto] = useState(false);
  const botaoMais = useRef<HTMLButtonElement>(null);
  // Fechar a folha devolve o foco ao botão "mais", para quem navega pelo teclado.
  const fecharMais = useCallback(() => { setMaisAberto(false); botaoMais.current?.focus(); }, []);
  // A folha só existe no celular: se a tela alargar com ela aberta, ela fecha.
  useEffect(() => {
    if (!maisAberto) return;
    const m = matchMedia(`(min-width: ${CORTES.tab}px)`);
    const f = () => { if (m.matches) setMaisAberto(false); };
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [maisAberto]);
  const [letreiro, setLetreiro] = useState<Evento[]>([]);
  const [transicao, setTransicao] = useState<{ n: number; nome: string; cor: string } | null>(null);
  useEffect(() => {
    // Linha do tempo (casa com o CSS de casca.css): as barras entram até ~70 ms, o nome é
    // escrito até ~170 ms (bipe de confirmação) e as barras saem até ~350 ms. No celular, sem transição.
    let n = 0, t: ReturnType<typeof setTimeout> | undefined, conf: ReturnType<typeof setTimeout> | undefined;
    const f = () => {
      const r = rotaAtual();
      // Tema suave com movimento: troca com continuidade (View Transitions); senão, direto.
      trocarComContinuidade(() => flushSync(() => { setRota(r); setMaisAberto(false); }));
      bipe("navegar");
      clearTimeout(conf); clearTimeout(t);
      if (faixaDaLargura(innerWidth) === "tel" || temaAtual()?.formas.transicao !== "varredura" || !movimentoAtual().animar) { setTransicao(null); return; }
      setTransicao({ n: ++n, ...destinoDa(r) });
      conf = setTimeout(() => bipe("aba"), 170);
      t = setTimeout(() => setTransicao(null), 400);
    };
    addEventListener("hashchange", f);
    return () => { removeEventListener("hashchange", f); clearTimeout(t); clearTimeout(conf); };
  }, []);
  // Trocar de estação volta o conteúdo ao topo (a moldura não rola).
  useEffect(() => { rolador().scrollTo({ top: 0, behavior: "auto" }); }, [rota]);
  const conectado = useTransmissao(null, (e) => {
    setLetreiro((l) => [e, ...l].slice(0, 12));
    // Pedido novo de permissão: bipe, notificação (aba fora de foco) e o quadro "aguardando você" na hora.
    const aviso = avisoDoEvento(e);
    if (aviso) { bipe("atencao"); notificar(aviso); apr.recarregar(); }
  });
  useEffect(() => { pedirNotificacaoNoPrimeiroClique(); }, []);
  useEffect(() => ouvirAvisos((d) => { bipe("atencao"); notificar(avisoDoPedido(d)); apr.recarregar(); }), []);

  const est = useDados(() => core("/estacoes"), 30000);
  const mis = useDados(() => core("/missoes"), 15000);
  const apr = useDados(() => core("/aprovacoes"), 8000);
  const temaDaAba = useTema()?.id;
  useEffect(() => { document.title = tituloComPendentes(t("casca.aba-do-navegador"), (apr.dados ?? []).length); }, [apr.dados, temaDaAba]);
  const enc = useDados(async () => ((await pedirSobre()).recursos ?? []).includes("encaminhamentos") ? core("/encaminhamentos") : null, 10000);
  const fin = useDados(() => web("/api/findings"), 60000);
  const gfa = useDados<any>(() => webSe("grafana", "/api/grafana/alertas").catch(() => null), 60000);
  const sobre = useDados(() => pedirSobre(), 0);
  const recursos: string[] = sobre.dados?.recursos ?? [];
  definirChamados(sobre.dados?.chamados);
  definirRegrasDeNome(sobre.dados?.nomes);
  const reg = usePacotes();
  useAcompanharVersao();
  const estacoes = estacoesComNome();
  const visiveis = estacoes.filter((e) => !e.requer || recursos.includes(e.requer));
  const barra = atalhosDaBarra(estacoes, recursos);
  const pacote = sobre.dados ? (sobre.dados.demonstracao ? "modo demonstração, sem pacote de ambiente" : `pacote ${sobre.dados.pacotes.map((p: any) => p.nome).join(" + ")}`) : null;

  const noAr = (est.dados ?? []).filter((e: any) => e.estado === "no ar" || e.estado === "rodando").length;
  const rodando = (mis.dados ?? []).filter((m: any) => m.estado === "rodando").length;
  const encPendentes = (enc.dados?.abertos ?? []).filter((e: any) => e.status !== "executando").length;
  const pendentes = (apr.dados ?? []).length + encPendentes;
  // Direto dos findings: não depende do investigador (que pode estar pausado).
  // Mais os críticos do Grafana do hub que estão disparando.
  const criticos = (fin.dados?.abertos ?? []).filter((f: any) => f.severity === "crit").length
    + (gfa.dados?.alertas ?? []).filter((a: any) => a.status === "disparando" && a.severidade === "critica").length;

  const tela = rota.startsWith("missao-") ? <Missao id={Number(rota.slice(7))} />
    : rota.startsWith("host-") ? <Host key={rota} nome={decodeURIComponent(rota.slice(5))} />
    : rota.split("?")[0] === "tripulacao" ? <EstacaoTripulacao key={rota} editar={new URLSearchParams(rota.split("?")[1] ?? "").get("editar")} novo={new URLSearchParams(rota.split("?")[1] ?? "").has("novo")} />
    : rota === "frota" ? <Frota /> : rota.split("?")[0] === "missoes" ? <Missoes key={rota} agente={new URLSearchParams(rota.split("?")[1] ?? "").get("agente")} pedido={new URLSearchParams(rota.split("?")[1] ?? "").get("pedido")} /> : rota.split("?")[0] === "alertas" ? <Alertas key={rota} abrir={new URLSearchParams(rota.split("?")[1] ?? "").get("abrir")} />
    : rota.split("?")[0] === "esteira" ? <Esteira key={rota} abrir={new URLSearchParams(rota.split("?")[1] ?? "").get("abrir")} />
    : rota === "comunicacoes" ? <Comunicacoes /> : rota === "executor" ? <Executor /> : rota === "registros" ? <Registros /> : rota.startsWith("diario") ? <Diario key={rota} /> : rota === "encaminhamentos" ? <Encaminhamentos />
    : rota === "trilha" ? <Trilha />
    : rota.startsWith("configuracao") ? <Configuracao key={rota} aba={new URLSearchParams(rota.split("?")[1] ?? "").get("aba")} filtroCluster={new URLSearchParams(rota.split("?")[1] ?? "").get("cluster")} />
    : <Ponte />;
  const ativa = rota.startsWith("missao-") ? "missoes" : rota.startsWith("host-") ? "ponte" : rota.split("?")[0];
  const contador = (id: string) => id === "missoes" ? Math.max(0, pendentes - encPendentes) : id === "encaminhamentos" ? encPendentes : 0;
  const maisContador = barra.mais.filter((e) => !barra.fixos.includes(e)).reduce((n, e) => n + contador(e.id), 0);
  const indicadores = <Indicadores est={est.dados ?? null} noAr={noAr} rodando={rodando} pendentes={pendentes} criticos={criticos}
    irPendentes={encPendentes && !(apr.dados ?? []).length ? "#encaminhamentos" : "#missoes"} />;

  return (
    <div className="ponte">
      <div className="cotovelo-alto" aria-hidden="true" />
      <div className="barra-alta">
        <div className="bloco" style={{ width: 40 }} aria-hidden="true" />
        <div className="titulo-ponte">
          <h1>{t("casca.titulo")}</h1>
          <div className="sub">
            <span className="sub-texto">{`${t("casca.subtitulo")} · `}</span>
            {reg.pacotes.length ? <SeletorPacote pacotes={reg.pacotes} itens={reg.itens} /> : <span className="sub-texto">{pacote}</span>}
            <span className="sub-texto"> · {conectado ? t("casca.conexao.no-ar") : t("casca.conexao.caiu")}</span>
          </div>
        </div>
        <div className="indicadores">
          <Tripulacao />
          {indicadores}
          <div className="relogio-e-som"><Sino pacotes={reg.pacotes} itens={reg.itens} total={reg.total} /><BotaoSom /></div>
        </div>
      </div>

      <nav className="faixa" aria-label={t("casca.faixa.aria")}>
        {visiveis.map((e) => (
          <button key={e.id} className={`estacao-btn ${ativa === e.id ? "ativa" : ""}`} style={{ ["--cor" as any]: e.cor }}
            aria-current={ativa === e.id ? "page" : undefined} onClick={() => { location.hash = e.id; }}>
            {contador(e.id) > 0 && <span className="contador">{contador(e.id)}</span>}
            <Icone id={e.id} tamanho={17} classe="icone-faixa" />
            {e.nome}
          </button>
        ))}
        <div className="resto" aria-hidden="true" />
        <VersaoNoMenu />
      </nav>

      <main className="conteudo"><FaixaDaVersao /><div key={rota} className={`troca-estacao ${transicao ? "com-transicao" : ""}`}>{tela}</div></main>
      <Transicao alvo={transicao} />
      <JanelaDaAtualizacao />

      <div className="cotovelo-baixo" aria-hidden="true" />
      <div className="barra-baixa">
        <div className="bloco" style={{ width: 90 }} aria-hidden="true" />
        <div className="letreiro" aria-live="polite">
          {letreiro.length ? letreiro.slice(0, 4).map((e) => `${hora(e.em)} · missão ${e.missao_id} · ${e.tipo}${e.dados?.nome ? ` ${e.dados.nome}` : ""}${e.dados?.para ? ` → ${e.dados.para}` : ""}`).join("   ▸   ") : t("casca.letreiro.vazio")}
        </div>
        {/* O relógio de bordo mora na barra de baixo: sempre à vista, sem empurrar o cabeçalho. */}
        <Relogio />
        <div className="bloco" style={{ width: 40 }} aria-hidden="true" />
      </div>

      <nav className="barra-tel" aria-label={t("casca.atalhos.aria")} style={{ gridTemplateColumns: `repeat(${barra.fixos.length + 1}, minmax(0, 1fr))` }}>
        {/* Até o pacote dizer o que tem (recursos), só os atalhos que não dependem dele: evita trocar um no meio. */}
        {barra.fixos.filter((e) => sobre.dados || !e.requer).map((e) => (
          <button key={e.id} className={`atalho ${ativa === e.id ? "ativa" : ""}`} style={{ ["--cor" as any]: e.cor }}
            aria-current={ativa === e.id ? "page" : undefined} onClick={() => { location.hash = e.id; }}>
            {contador(e.id) > 0 && <span className="contador">{contador(e.id)}</span>}
            <Icone id={e.id} tamanho={24} classe="marca" />
            <span className="nome">{e.nome}</span>
          </button>
        ))}
        <button ref={botaoMais} className={`atalho mais ${barra.fixos.some((e) => e.id === ativa) ? "" : "ativa"}`} aria-haspopup="dialog" aria-expanded={maisAberto}
          onClick={() => setMaisAberto(true)}>
          {maisContador > 0 && <span className="contador">{maisContador}</span>}
          <Icone id="mais" tamanho={24} classe="marca" />
          <span className="nome">mais</span>
        </button>
      </nav>
      {maisAberto && (
        <FolhaMais estacoes={visiveis} ativa={ativa} contador={contador} fechar={fecharMais}>
          <div className="folha-indicadores">{indicadores}</div>
          <div className="folha-rodape"><Relogio /><BotaoSom /></div>
          <VersaoNoMenu aoAbrir={fecharMais} />
        </FolhaMais>
      )}
    </div>
  );
}

createRoot(document.getElementById("raiz")!).render(<StrictMode><Fundo /><App /></StrictMode>);
