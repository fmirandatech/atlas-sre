/**
 * A missão como conversa (plano 8), no espírito do Claude Code no terminal:
 *  - uma coluna: as suas mensagens e as do agente; a última do agente é o resultado;
 *  - cada ferramenta numa linha (clique ou Ctrl+O abre a saída ou a diferença);
 *  - os pedidos de permissão na própria conversa (teclas 1, 2, 3);
 *  - a caixa fixa no rodapé: Enter envia, Shift+Enter quebra a linha, Ctrl+V e arrastar anexam;
 *    no toque, Enter quebra a linha e quem envia é o botão "Enviar"; o botão "anexar" abre os arquivos;
 *  - a linha de estado: o que o agente faz agora, custo e modo (Shift+Tab troca; Esc interrompe).
 * As dicas de teclado têm a classe .dica-teclado e somem no toque; os botões continuam.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as TeclaReact } from "react";
import { core, postar, useAtividade, type Evento } from "../api.ts";
import { Md, Copiar, Lampada, desde, ROTULO_ESTADO_MISSAO } from "../pecas.tsx";
import { t as vt } from "../vocabulario.ts";
import { useAnexos, AnexosEnviados, ACEITOS } from "../anexos.tsx";
import { montarConversa, deveEnviar, tetoDaCaixa, estaCompondo, type ItemConversa } from "../conversa-logica.ts";
import { useArroba } from "../arroba-caixa.tsx";
import { rolador } from "../rolagem.ts";
import { acompanhaConversa } from "../layout-logica.ts";
import { teclasDoCartao, atalhoDecide } from "../permissao-logica.ts";
import { useAvatares } from "../Tripulacao.tsx";
import { CopiaDaMissao } from "../Entregas.tsx";
import { AUTONOMIAS, modoAtual } from "../../../src/core/autonomia.ts";
import { Aprovacao, AprovarPlano, AssumirNoTerminal, NoDiario, ComentarioParaPostar, DespacharExecucao } from "./Missao.tsx";
import { blocosDoFollowup } from "../followup.ts";
import { chamadoDaMissao } from "../entrega.tsx";
import { PedidosAPacotes } from "../CartaoMensageiro.tsx";
import { fioDosPedidos } from "../mensageiro-logica.ts";

const MODOS = ["propoe", "aceita-edicoes", "leitura", "plano", "auto", "livre"];
const ROTULO_ATIVIDADE: Record<string, string> = { pensando: "pensando", escrevendo: "escrevendo", ferramenta: "usando", falando: "respondendo" };

function segundos(desdeIso: string | null | undefined, agora: number): string {
  if (!desdeIso) return "";
  const s = Math.max(0, Math.round((agora - new Date(desdeIso).getTime()) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** A media query vale agora? Acompanha a troca (girar o tablet, ligar um mouse). */
function useMidia(consulta: string): boolean {
  const vale = () => { try { return matchMedia(consulta).matches; } catch { return false; } };
  const [sim, setSim] = useState(vale);
  useEffect(() => {
    let m: MediaQueryList; try { m = matchMedia(consulta); } catch { return; }
    const f = () => setSim(m.matches);
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [consulta]);
  return sim;
}

function LinhaFerramenta({ i, aberto }: { i: ItemConversa; aberto: boolean }) {
  const [abrir, setAbrir] = useState(false);
  const ver = aberto || abrir;
  const marca = !i.resultado ? "…" : i.resultado.erro ? "✗" : "✓";
  return (
    <div className={`cv-ferramenta ${i.resultado?.erro ? "erro" : ""}`}>
      <button className="cv-ferramenta-linha" onClick={() => setAbrir(!abrir)} aria-expanded={ver}>
        <span className="cv-ponto">●</span> <b>{i.nome}</b> <span className="cv-detalhe">{i.detalhe}</span> <span className="cv-marca">{marca}</span>
      </button>
      {ver && (i.diferenca || i.resultado) && (
        i.diferenca
          ? <pre className="cmd diferenca">{i.diferenca.split("\n").map((l, n) => <span key={n} className={l.startsWith("+") && !l.startsWith("+++") ? "mais" : l.startsWith("-") && !l.startsWith("---") ? "menos" : undefined}>{l}{"\n"}</span>)}</pre>
          : <pre className="cmd">{i.resultado?.resumo || "(sem saída)"}</pre>
      )}
    </div>
  );
}

export function Conversa({ d, eventos, recarregar }: { d: any; eventos: Evento[]; recarregar: () => void }) {
  const id = Number(d.id);
  const viva = ["fila", "rodando", "aguardando"].includes(d.estado);
  const podeContinuar = !viva && d.capacidades?.retomarNoTerminal && d.sessao;
  const ax = useAnexos();
  const [texto, setTexto] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [detalhes, setDetalhes] = useState(false);
  const [sobre, setSobre] = useState(false);
  const [atividade, setAtividade] = useState<{ fase: string; ferramenta: string | null; texto?: string } | null>(null);
  const [agora, setAgora] = useState(Date.now());
  const caixa = useRef<HTMLTextAreaElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);
  // Toque: Enter quebra a linha e as dicas de teclado somem. Celular: o texto de ajuda da caixa encurta,
  // porque o placeholder longo empurraria a caixa para várias linhas.
  const toque = useMidia("(pointer: coarse)");
  const estreita = !useMidia("(min-width: 600px)");
  const avatar = useAvatares();
  // O @ da caixa: sugestões de caminho (a pasta do pacote; no pacote Atlas, as pastas do HOME).
  const arroba = useArroba(caixa, texto, setTexto);
  const fio = useRef<HTMLDivElement>(null);

  useAtividade(id, (a) => setAtividade({ fase: a.fase, ferramenta: a.ferramenta, texto: a.fase === "falando" ? a.texto : undefined }));
  // Com o plano pronto não há agente trabalhando, embora a missão siga aberta: o texto ao vivo não pode ficar para trás.
  const semAgente = !viva || d.fase === "plano-pronto";
  useEffect(() => { if (semAgente) setAtividade(null); }, [semAgente]);
  useEffect(() => { if (!viva) return; const t = setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(t); }, [viva]);

  const itens = useMemo(() => montarConversa(eventos, {
    pedido: d.pedido, mostrarPedido: d.origem !== "boas-vindas",
    anexosPedido: (d.anexos ?? []).filter((a: any) => a.fase === "pedido"),
  }), [eventos, d.pedido, d.origem, d.anexos]);
  const pendentes: any[] = (d.aprovacoes ?? []).filter((a: any) => a.estado === "pendente" && a.ferramenta !== "plano");
  const naConversa = new Set(itens.filter((i) => i.tipo === "permissao").map((i) => i.aprovacao));

  // Abre no fim da conversa, como o terminal, e acompanha enquanto você estiver no fim. Vai até o fim da rolagem,
  // não até a última linha: a caixa de texto fica presa embaixo e cobriria os botões do pedido e a resposta.
  const abriu = useRef(false), acompanha = useRef(true), topo = useRef(0);
  const irAoFim = () => { const c = rolador(); acompanha.current = true; c.scrollTo({ top: c.scrollHeight, behavior: "instant" }); };
  useEffect(() => {
    // A Ponte volta ao topo quando troca de tela (efeito do pai, que roda depois): rola depois dele.
    if (abriu.current || !itens.length) return;
    abriu.current = true;
    setTimeout(irAoFim, 120);
  }, [itens.length]);
  useEffect(() => {
    const aoRolar = () => { const c = rolador(); acompanha.current = acompanhaConversa(acompanha.current, topo.current, c); topo.current = c.scrollTop; };
    document.addEventListener("scroll", aoRolar, { capture: true, passive: true });
    // Qualquer crescimento conta: mensagem nova, cartão, texto ao vivo, markdown que assentou depois.
    const obs = new ResizeObserver(() => { if (abriu.current && acompanha.current) irAoFim(); });
    if (fio.current) obs.observe(fio.current);
    return () => { document.removeEventListener("scroll", aoRolar, { capture: true }); obs.disconnect(); };
  }, []);

  const enviar = async () => {
    if (ax.enviando) { setMsg("Espere os anexos terminarem de subir."); return; }
    const t = texto.trim() || (ax.ids.length ? "Veja os anexos." : viva ? "" : "Continue de onde parou e conclua a entrega.");
    if (!t) return;
    if (!viva && !podeContinuar) { setMsg(vt("missao.encerrada.sem-continuar")); return; }
    try { await postar("core", `/missoes/${id}/intervir`, { texto: t, anexos: ax.ids }); setTexto(""); ax.limpar(); setMsg(null); recarregar(); }
    catch (e: any) { setMsg(e.message); }
  };
  const trocarModo = async () => {
    const atual = MODOS.indexOf(d.autonomia);
    const prox = MODOS[(atual + 1) % MODOS.length];
    try { await postar("core", `/missoes/${id}/modo`, { autonomia: prox }); recarregar(); } catch (e: any) { setMsg(e.message); }
  };
  const interromper = async () => { await postar("core", `/missoes/${id}/interromper`); recarregar(); };
  const decidir = async (decisao: "aprovar" | "sempre" | "negar") => {
    const a = pendentes[0]; if (!a || !atalhoDecide(a)) return;
    if (decisao === "sempre" && !(Array.isArray(a.sugestoes) && a.sugestoes.length)) return;
    // Com um motivo escrito no cartão de outro pacote, a tecla não aprova (o botão também não): o texto se perderia.
    if (a.pedido && decisao === "aprovar" && document.querySelector<HTMLInputElement>(`.aprovacao[data-aprovacao="${a.id}"] input`)?.value.trim()) return;
    await postar("core", `/aprovacoes/${a.id}`, { decisao }); recarregar();
  };

  // Teclas da página (fora da caixa): Esc interrompe, Shift+Tab troca o modo, Ctrl+O abre tudo, 1/2/3 respondem o pedido, "/" foca a caixa.
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      const naCaixa = (e.target as HTMLElement)?.closest?.("textarea, input, select");
      if (e.key === "Escape" && viva && !e.defaultPrevented) { e.preventDefault(); void interromper(); return; }
      if (e.key === "Tab" && e.shiftKey) { e.preventDefault(); void trocarModo(); return; }
      if ((e.key === "o" || e.key === "O") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); setDetalhes((x) => !x); return; }
      if (naCaixa) return;
      if (e.key === "/") { e.preventDefault(); caixa.current?.focus(); return; }
      if (pendentes.length && ["1", "2", "3"].includes(e.key)) { e.preventDefault(); void decidir(e.key === "1" ? "aprovar" : e.key === "2" ? "sempre" : "negar"); }
    };
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  });

  const chave = chamadoDaMissao(d);
  const blocoJira = d.resultado ? blocosDoFollowup(d.resultado).jira : null;
  // A caixa cresce com o texto (inclusive a linha longa que quebra sozinha), até 40% da altura
  // visível; depois, rola. A altura visível vem do visualViewport: com o teclado do celular aberto,
  // ela encolhe, e a caixa encolhe junto para o campo e o "Enviar" continuarem à vista.
  // Multiplica pela escala da pinça (como em main.tsx): ampliar com dois dedos não encolhe a caixa.
  const alturaDoVv = () => { const vv = window.visualViewport; return vv ? vv.height * (vv.scale || 1) : window.innerHeight; };
  const [alturaVisivel, setAlturaVisivel] = useState(alturaDoVv);
  useEffect(() => {
    const vv = window.visualViewport;
    const f = () => setAlturaVisivel(alturaDoVv());
    vv?.addEventListener("resize", f); addEventListener("resize", f);
    return () => { vv?.removeEventListener("resize", f); removeEventListener("resize", f); };
  }, []);
  useLayoutEffect(() => {
    const t = caixa.current; if (!t) return;
    t.style.height = "auto";
    const teto = tetoDaCaixa(alturaVisivel);
    t.style.height = `${Math.min(t.scrollHeight, teto)}px`;
    t.style.overflowY = t.scrollHeight > teto ? "auto" : "hidden";
  }, [texto, alturaVisivel]);
  const podeEscrever = viva || podeContinuar;
  const comoEnviar = toque ? "o botão Enviar manda" : "Enter envia · Shift+Enter quebra a linha";
  const dicaCaixa = toque ? "@ cita um caminho · anexar manda um arquivo" : "@ cita um caminho · Ctrl+V cola um print";
  const estadoAgora = atividade && viva
    ? `${ROTULO_ATIVIDADE[atividade.fase] ?? atividade.fase}${atividade.ferramenta ? ` ${atividade.ferramenta}` : ""}…`
    : viva ? (pendentes.length ? "esperando você" : d.estado === "fila" ? "na fila" : "trabalhando…") : ROTULO_ESTADO_MISSAO[d.estado] ?? d.estado;

  return (
    <div className={`cv leitura ${sobre ? "soltando" : ""}`}
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); setSobre(true); } }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setSobre(false); }}
      onDrop={(e) => { e.preventDefault(); setSobre(false); ax.adicionar([...(e.dataTransfer?.files ?? [])]); caixa.current?.focus(); }}>

      <header className="cv-topo">
        <img src={avatar(d.agente)} alt="" width={28} height={28} />
        <div className="cv-titulo">
          <b>{d.titulo}</b>
          <span className="fraco pequeno"> · {d.agente} · <Lampada estado={d.estado} /> {ROTULO_ESTADO_MISSAO[d.estado] ?? d.estado}{Number(d.custo_usd) ? ` · US$ ${Number(d.custo_usd).toFixed(2)}` : ""}</span>
        </div>
        <details className="cv-menu">
          <summary aria-label="mais opções">⋯</summary>
          <div className="cv-menu-lista">
            {d.terminal && <AssumirNoTerminal missao={d} />}
            {d.terminal && <NoDiario id={id} />}
            <a href="#trilha">trilha do pacote</a>
            <button onClick={() => setDetalhes((x) => !x)}>{detalhes ? "recolher" : "abrir"} as ferramentas<span className="dica-teclado"> (Ctrl+O)</span></button>
            <details><summary>detalhes técnicos</summary>
              <div className="pequeno">missão {id} · motor {d.motor}{d.modelo ? ` (${d.modelo})` : ""} · criada {desde(d.criada_em)}{d.turnos ? ` · ${d.turnos} turnos` : ""}</div>
              <div className="pequeno" style={{ whiteSpace: "pre-wrap", marginTop: 6 }}><b>Pedido original:</b> {d.pedido}</div>
            </details>
            <a href="#missoes">voltar ao quadro</a>
          </div>
        </details>
      </header>
      <CopiaDaMissao missao={{ id: Number(id), ramo: d.ramo, pasta_trabalho: d.pasta_trabalho, estado: d.estado }} />

      <div className="cv-fio" ref={fio}>
        {itens.map((i) => {
          if (i.tipo === "operador") return (
            <div key={i.chave} className="cv-msg cv-eu"><div className="cv-balao"><Md texto={i.texto ?? ""} />{i.anexos?.length ? <AnexosEnviados anexos={i.anexos} /> : null}</div></div>
          );
          if (i.tipo === "agente") return (
            <div key={i.chave} className={`cv-msg cv-agente ${i.ultima && !viva ? "cv-resultado" : ""}`}>
              <img src={avatar(i.agente ?? d.agente)} alt="" width={26} height={26} />
              <div className="cv-balao"><Md texto={i.texto ?? ""} />{i.ultima && !viva && <Copiar texto={i.texto ?? ""} />}</div>
            </div>
          );
          if (i.tipo === "ferramenta") return <LinhaFerramenta key={i.chave} i={i} aberto={detalhes} />;
          if (i.tipo === "subagente") return <div key={i.chave} className="cv-linha fraco">{i.estado === "inicio" ? "▶" : "■"} subagente <b>{i.nome}</b> {i.texto}</div>;
          if (i.tipo === "aviso") return <div key={i.chave} className="cv-aviso">{i.texto}</div>;
          // permissão: pendente vira o cartão; decidida, uma linha
          const a = pendentes.find((x) => Number(x.id) === i.aprovacao);
          if (a) return <div key={i.chave} className="cv-permissao"><Aprovacao a={a} aoDecidir={recarregar} /><div className="pequeno fraco dica-teclado">{teclasDoCartao(a)}</div></div>;
          if (i.estado === "pendente") return null;
          return <div key={i.chave} className={`cv-linha ${i.estado === "negada" ? "negada" : ""}`}>⚑ {i.estado === "aprovada-sempre" ? (i.alcance === "missao" ? "permitido nesta missão" : "permitido sempre neste pacote") : i.estado === "aprovada" ? "permitido" : i.estado === "negada" ? "negado" : i.estado === "expirada" ? "expirou sem resposta" : i.estado}: {i.resumo}</div>;
        })}
        {pendentes.filter((a) => !naConversa.has(Number(a.id))).map((a) => <div key={`pp${a.id}`} className="cv-permissao"><Aprovacao a={a} aoDecidir={recarregar} /></div>)}
        {d.fase === "plano-pronto" && <div className="cv-permissao"><AprovarPlano missao={d} aoDecidir={recarregar} /></div>}
        {!semAgente && atividade?.texto && (
          <div className="cv-msg cv-agente cv-ao-vivo"><img src={avatar(d.agente)} alt="" width={26} height={26} /><div className="cv-balao"><Md texto={atividade.texto} /><span className="cv-cursor">▍</span></div></div>
        )}
        {!viva && chave && blocoJira && <div className="cv-acao"><ComentarioParaPostar missaoId={id} chave={chave} inicial={blocoJira} /></div>}
        {!viva && d.entrega?.tipo === "diagnostico" && chave && <div className="cv-acao"><DespacharExecucao missao={d} chave={chave} /></div>}
        {d.mensageiro?.length ? <div className="cv-acao"><h4>{vt("mensageiro.lista.titulo")}</h4><PedidosAPacotes lista={fioDosPedidos(d.mensageiro)} /></div> : null}
      </div>

      <div className="cv-rodape">
        <div className="cv-estado">
          <span className={viva ? "cv-girando" : ""}>{viva ? "✻" : "·"}</span> {estadoAgora}{viva && d.iniciada_em ? ` · ${segundos(d.iniciada_em, agora)}` : ""}
          {Number(d.custo_usd) ? ` · US$ ${Number(d.custo_usd).toFixed(3)}` : ""}
          <button className={`cv-modo ${d.autonomia === "livre" ? "livre" : ""}`} onClick={trocarModo} title="toque para trocar o modo (Shift+Tab no teclado)">modo: {AUTONOMIAS[modoAtual(d.autonomia)] ?? d.autonomia}<span className="dica-teclado"> ⇧⇥</span></button>
          {viva && <button className="cv-esc" onClick={interromper} title="interrompe o agente (Esc no teclado)">interromper<span className="dica-teclado"> (Esc)</span></button>}
        </div>
        {ax.lista.length > 0 && (
          <div className="cv-anexos">
            {ax.lista.map((a) => (
              <span key={a.chave} className={`cv-chip ${a.estado}`} title={a.erro ?? a.nome}>
                {a.previa ? <img src={a.previa} alt="" /> : "📄"} {a.nome}{a.estado === "enviando" ? " …" : a.estado === "erro" ? " ✗" : ""}
                <button onClick={() => ax.remover(a.chave)} aria-label={`tirar ${a.nome}`}>×</button>
              </span>
            ))}
          </div>
        )}
        {arroba.lista}
        <div className="cv-caixa">
          <span className="cv-prompt" aria-hidden>&gt;</span>
          <textarea ref={caixa} rows={1} value={texto} onChange={(e) => { setTexto(e.target.value); arroba.olhar(e.target.value, e.target.selectionStart ?? e.target.value.length); }}
            onBlur={arroba.saiu} onPaste={ax.aoColar}
            aria-label="mensagem para o agente"
            placeholder={viva ? (estreita ? "Instrução para o agente…" : `Mande uma instrução: o agente recebe no meio do trabalho. (${comoEnviar})`)
              : podeContinuar ? `${d.agente === "imediato" ? vt("conversa.responder.copiloto") : "Continue a conversa…"}${estreita ? "" : ` (${comoEnviar} · ${dicaCaixa})`}`
              : d.capacidades?.retomarNoTerminal ? "Esta missão parou antes de a conversa começar. Inicie outra."
              : estreita ? "Este motor não continua a missão." : "Este motor não continua missões encerradas."}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || arroba.tecla(e)) return;
              if (deveEnviar(e.key, { shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey, compondo: estaCompondo(e.nativeEvent.isComposing, e.keyCode) }, toque)) { e.preventDefault(); void enviar(); }
            }} />
          <div className="cv-botoes">
            <button type="button" className="cv-anexar" onClick={() => arquivo.current?.click()} disabled={!podeEscrever}
              aria-label="anexar arquivo" title="anexar imagem, PDF, planilha ou texto (também dá para colar ou arrastar)">anexar</button>
            <button type="button" className="cv-enviar" onMouseDown={(e) => e.preventDefault()} onClick={() => void enviar()} disabled={!podeEscrever || ax.enviando}
              title={ax.enviando ? "espere os anexos terminarem de subir" : "enviar a mensagem ao agente"}>{ax.enviando ? "anexos…" : "Enviar"}</button>
          </div>
          <input ref={arquivo} type="file" multiple accept={ACEITOS} hidden onChange={(e) => { ax.adicionar([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </div>
        {msg && <div className="aviso erro">{msg}</div>}
      </div>
      {sobre && <div className="cv-soltar">solte para anexar</div>}
    </div>
  );
}
