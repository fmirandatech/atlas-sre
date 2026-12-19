/**
 * Painel "Em andamento" de uma missão: dá para ver e sentir que algo está acontecendo.
 *  - pulso AO VIVO e cronômetro; fases (Na fila › Entendendo › Coletando › Delegando › Escrevendo › Concluída);
 *  - "Agora": o que o agente está fazendo neste instante (sinais ao vivo + último passo aberto);
 *  - sinal de vida: "trabalhando, sem novidade há N s" quando o agente pensa por mais tempo;
 *  - passos (ferramenta -> resultado) com spinner e duração; uma raia por subagente.
 * Ao terminar, encolhe para o resumo e toca o bipe de conclusão (e avisa no desktop, se a aba não estiver em foco).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAtividade, type Atividade, type Evento } from "./api.ts";
import { bipe, somLigado } from "./som.ts";
import { movimentoAtual } from "./movimento.ts";
import { FASES, faseAtual, montarPassos, montarRaias, rotuloFerramenta, duracao, subagentesPendentes, duracaoPorFase, ultimaRodada, falaAtual, trechoDoBalao, passoDaDigitacao, type Fala, type SinalFala } from "./progresso-logica.ts";

const ATIVA = ["fila", "rodando", "aguardando"];

function useAgora(ligado: boolean) {
  const [t, setT] = useState(Date.now());
  useEffect(() => { if (!ligado) return; const i = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(i); }, [ligado]);
  return t;
}

function avisarDesktop(titulo: string, corpo: string) {
  try {
    if (!("Notification" in window) || document.hasFocus()) return;
    if (Notification.permission === "granted") new Notification(titulo, { body: corpo, tag: titulo });
  } catch { /* sem notificação: o bipe já avisou */ }
}

export function Progresso({ missao, eventos }: { missao: any; eventos: Evento[] }) {
  // Plano pronto: não há agente rodando, só a espera pelo seu clique.
  const viva = ATIVA.includes(missao.estado) && missao.fase !== "plano-pronto";
  const agora = useAgora(viva);
  const [sinais, setSinais] = useState<Record<string, Atividade>>({});
  const [verComoFoi, setVerComoFoi] = useState(false);
  const [falas, setFalas] = useState<Record<string, SinalFala>>({});
  useAtividade(Number(missao.id), (a) => {
    if (a.fase === "falando") setFalas((f) => ({ ...f, [a.agente ?? ""]: a }));
    else setSinais((s) => ({ ...s, [a.agente ?? ""]: a }));
  });

  // Pede permissão de notificação uma vez, quando há missão rodando na tela.
  useEffect(() => { try { if (viva && "Notification" in window && Notification.permission === "default") void Notification.requestPermission(); } catch { /* ok */ } }, [viva]);

  // Bipe e aviso quando a missão termina ou passa a esperar você (só na transição, não ao abrir a tela).
  const anterior = useRef(missao.estado);
  useEffect(() => {
    const de = anterior.current, para = missao.estado;
    anterior.current = para;
    if (de === para) return;
    if (para === "concluida") { bipe("concluida"); avisarDesktop(`Missão ${missao.id} concluída`, missao.titulo); }
    else if (para === "falhou") { bipe("atencao"); avisarDesktop(`Missão ${missao.id} falhou`, missao.erro ?? missao.titulo); }
    else if (para === "aguardando") { bipe("atencao"); avisarDesktop(`Missão ${missao.id} precisa de você`, "Há uma aprovação esperando no Atlas."); }
  }, [missao.estado]);

  const passos = useMemo(() => montarPassos(eventos), [eventos]);
  const raias = useMemo(() => montarRaias(eventos, passos), [eventos, passos]);
  const lider = sinais[""];
  const escrevendo = lider?.fase === "escrevendo" && agora - new Date(lider.em).getTime() < 15000;
  const fase = faseAtual(eventos, missao.estado, escrevendo);
  const inicio = new Date(missao.iniciada_em ?? missao.criada_em).getTime();
  const fim = missao.terminada_em ? new Date(missao.terminada_em).getTime() : agora;
  const ultimoSinal = Math.max(...eventos.map((e) => new Date(e.em).getTime()), ...Object.values(sinais).map((s) => new Date(s.em).getTime()), inicio);
  const parado = agora - ultimoSinal;
  const pendentes = subagentesPendentes(eventos);

  // A frase do "Agora": aprovação pendente > subagente rodando > sinal ao vivo > passo aberto > última fala.
  const agoraTexto = (() => {
    if (missao.estado === "fila") return "na fila, esperando uma vaga para rodar";
    if (missao.estado === "aguardando") return "aguardando a sua aprovação (veja abaixo)";
    const raiaViva = raias.find((r) => !r.fim);
    if (raiaViva) {
      const s = sinais[raiaViva.nome];
      const faz = s && agora - new Date(s.em).getTime() < 15000 ? (s.fase === "ferramenta" ? rotuloFerramenta(s.ferramenta ?? "") : s.fase === "escrevendo" ? "escrevendo o relatório" : "pensando") : raiaViva.atual ?? "trabalhando";
      return `agente ${raiaViva.nome}: ${faz}`;
    }
    if (lider && agora - new Date(lider.em).getTime() < 15000) {
      return lider.fase === "ferramenta" ? rotuloFerramenta(lider.ferramenta ?? "") : lider.fase === "escrevendo" ? "escrevendo a entrega" : "pensando no próximo passo";
    }
    const aberto = [...passos].reverse().find((p) => !p.fim && !p.agente);
    if (aberto) return aberto.rotulo;
    return "pensando no próximo passo";
  })();
  const falaAgora = falaAtual(Object.values(falas), eventos, agora);

  if (!viva) {
    const ferramentas = passos.length;
    return (
      <div className={`progresso fim ${missao.estado}`}>
        <span className={`lampada ${missao.estado === "concluida" ? "ok" : "crit"}`} />
        <span>{missao.fase === "plano-pronto" ? "plano pronto" : missao.estado === "concluida" ? "concluída" : missao.estado === "falhou" ? "falhou" : "cancelada"} em {duracao((missao.fase === "plano-pronto" ? Math.max(...eventos.map((e) => new Date(e.em).getTime()), inicio) : fim) - inicio)}{missao.fase === "plano-pronto" ? ", esperando a sua aprovação abaixo" : ""}</span>
        <span className="fraco">· {ferramentas} passo{ferramentas === 1 ? "" : "s"}{raias.length ? ` · ${raias.length} subagente${raias.length > 1 ? "s" : ""}` : ""}{Number(missao.custo_usd) ? ` · US$ ${Number(missao.custo_usd).toFixed(2)}` : ""}</span>
        {pendentes.length > 0 && <span className="aviso" style={{ margin: 0 }}>O agente parou esperando {pendentes.join(", ")}. Use "continuar" para ele concluir.</span>}
        {eventos.length > 0 && <button className="pilula contorno" onClick={() => setVerComoFoi(!verComoFoi)}>{verComoFoi ? "fechar" : "ver como foi"}</button>}
        {verComoFoi && <ComoFoi missao={missao} eventos={eventos} />}
      </div>
    );
  }

  const visiveis = passos.filter((p) => !p.agente).slice(-6);
  return (
    <div className="progresso vivo" aria-live="polite">
      <div className="progresso-topo">
        <span className="ao-vivo"><i />ao vivo</span>
        <span className="cronometro dado">{duracao(agora - inicio)}</span>
        <span className="fraco pequeno">{passos.length} passo{passos.length === 1 ? "" : "s"}{raias.length ? ` · ${raias.length} subagente${raias.length > 1 ? "s" : ""}` : ""}</span>
      </div>
      <ol className="fases">
        {FASES.map((f, i) => <li key={f} className={i < fase ? "feita" : i === fase ? "atual" : ""}>{f}</li>)}
      </ol>
      {falaAgora && <Balao fala={falaAgora} />}
      <div className={`agora${falaAgora ? " placa" : ""}`}>
        <span className="rotulo">agora</span>
        <span className="frase" key={agoraTexto}>{agoraTexto}</span>
        {parado > 20000 && missao.estado === "rodando" && <span className="fraco pequeno">trabalhando, sem novidade há {duracao(parado)}</span>}
      </div>
      <div className="varredura" />
      {raias.length > 0 && <div className="raias">
        {raias.map((r, i) => (
          <div key={i} className={`raia ${r.fim ? "feita" : "viva"}`}>
            <div className="raia-cab"><b>{r.nome}</b><span className="fraco pequeno">{r.fim ? `pronto em ${duracao(new Date(r.fim).getTime() - new Date(r.inicio).getTime())}` : duracao(agora - new Date(r.inicio).getTime())} · {r.passos} passo{r.passos === 1 ? "" : "s"}</span></div>
            <div className="pequeno fraco raia-tarefa">{r.tarefa}</div>
            {!r.fim && r.atual && <div className="pequeno">› {r.atual}</div>}
          </div>
        ))}
      </div>}
      {visiveis.length > 0 && <ul className="passos">
        {passos.filter((p) => !p.agente).length > visiveis.length && <li className="fraco pequeno">… {passos.filter((p) => !p.agente).length - visiveis.length} passos antes</li>}
        {visiveis.map((p) => (
          <li key={p.id} className={p.fim ? (p.erro ? "erro" : "ok") : "rodando"}>
            <span className="icone" aria-hidden />
            <span>{p.rotulo}</span>
            <span className="fraco dado">{p.fim ? duracao(new Date(p.fim).getTime() - new Date(p.inicio).getTime()) : duracao(agora - new Date(p.inicio).getTime())}</span>
          </li>
        ))}
      </ul>}
    </div>
  );
}

/** Linha do tempo completa de uma missão encerrada: fases com duração, passos por agente, subagentes e aprovações. */
function ComoFoi({ missao, eventos }: { missao: any; eventos: Evento[] }) {
  const passos = montarPassos(eventos);
  const raias = montarRaias(eventos, passos);
  // Missão continuada: as fases contam a última rodada (o tempo parado entre rodadas não entra).
  const rodada = ultimaRodada(eventos);
  const continuada = rodada.length < eventos.length;
  const fases = duracaoPorFase(rodada, continuada ? rodada[0].em : (missao.iniciada_em ?? missao.criada_em), missao.terminada_em);
  const total = Math.max(1, fases.reduce((s, f) => s + f.ms, 0));
  const agentes = [...new Set(passos.map((p) => p.agente ?? ""))];
  const ms = (a: string, b: string | null) => (b ? new Date(b).getTime() - new Date(a).getTime() : 0);
  return (
    <div className="como-foi">
      {continuada && <div className="fraco pequeno" style={{ marginBottom: 4 }}>Fases da última rodada (a missão foi continuada). Os passos abaixo incluem todas as rodadas.</div>}
      <div className="barra-fases" role="img" aria-label={fases.map((f) => `${f.fase} ${duracao(f.ms)}`).join(", ")}>
        {fases.map((f) => <span key={f.fase} style={{ flexGrow: f.ms / total }} title={`${f.fase}: ${duracao(f.ms)}`}><b>{f.fase}</b> {duracao(f.ms)}</span>)}
      </div>
      {raias.length > 0 && <div className="raias">
        {raias.map((r, i) => (
          <div key={i} className="raia feita">
            <div className="raia-cab"><b>{r.nome}</b><span className="fraco pequeno">{r.fim ? duracao(ms(r.inicio, r.fim)) : "não terminou"} · {r.passos} passo{r.passos === 1 ? "" : "s"}</span></div>
            <div className="pequeno fraco raia-tarefa">{r.tarefa}</div>
          </div>
        ))}
      </div>}
      {agentes.map((ag) => (
        <div key={ag} className="como-foi-agente">
          <div className="rotulo">{ag || missao.agente}</div>
          <ul className="passos">
            {passos.filter((p) => (p.agente ?? "") === ag).map((p) => (
              <li key={p.id} className={p.fim ? (p.erro ? "erro" : "ok") : "erro"}>
                <span className="icone" aria-hidden /><span>{p.rotulo}</span><span className="fraco dado">{p.fim ? duracao(ms(p.inicio, p.fim)) : "sem resposta"}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {(missao.aprovacoes ?? []).length > 0 && <div className="como-foi-agente">
        <div className="rotulo">aprovações</div>
        <ul className="passos">
          {missao.aprovacoes.map((a: any) => (
            <li key={a.id} className={a.estado === "aprovada" ? "ok" : "erro"}>
              <span className="icone" aria-hidden /><span>{a.resumo}</span><span className="fraco dado">{a.estado}{a.decidida_em ? ` em ${duracao(ms(a.pedida_em, a.decidida_em))}` : ""}</span>
            </li>
          ))}
        </ul>
      </div>}
    </div>
  );
}

/** Sem movimento ("reduzir movimento" do sistema ou o interruptor desligado): a fala aparece pronta. */
const semMovimento = () => !movimentoAtual().animar;

/**
 * Balão de diálogo (RPG de Super Nintendo): a fala do agente digitada letra a letra, sem histórico.
 * Fala nova vira a página; ao terminar, o ▼ pisca. A fala que já estava na tela ao abrir aparece pronta.
 */
function Balao({ fala }: { fala: Fala }) {
  const { texto: alvo } = useMemo(() => trechoDoBalao(fala.texto), [fala.texto]);
  const [mostrado, setMostrado] = useState(0);
  const chave = useRef<string | null>(null);
  const primeira = useRef(true);
  const anteriorAlvo = useRef("");
  const ultimoSom = useRef(0);

  // Fala nova: recomeça do zero (a primeira, que já estava na tela ao abrir, aparece inteira).
  if (chave.current !== fala.chave) {
    const inteira = primeira.current && !fala.aoVivo;
    chave.current = fala.chave; primeira.current = false; anteriorAlvo.current = alvo;
    if (mostrado !== (inteira || semMovimento() ? alvo.length : 0)) setMostrado(inteira || semMovimento() ? alvo.length : 0);
  } else if (anteriorAlvo.current !== alvo) {
    // A mesma fala cresceu e o começo do trecho foi cortado: mantém o que já foi digitado do fim.
    const antes = anteriorAlvo.current, ja = antes.slice(0, mostrado).replace(/^…/, "");
    const onde = ja.length > 12 ? alvo.indexOf(ja.slice(-12)) : -1;
    anteriorAlvo.current = alvo;
    const novo = onde >= 0 ? onde + 12 : Math.min(mostrado, alvo.length);
    if (novo !== mostrado) setMostrado(novo);
  }

  useEffect(() => {
    if (mostrado >= alvo.length) return;
    let raf = 0;
    const t0 = performance.now();
    const quadro = (t: number) => {
      const n = passoDaDigitacao(mostrado, alvo.length, t - t0);
      if (n > 0) {
        if (somLigado() && t - ultimoSom.current > 75 && /\S/.test(alvo[mostrado] ?? "")) { ultimoSom.current = t; bipe("fala"); }
        setMostrado((m) => Math.min(alvo.length, m + n));
        return;
      }
      raf = requestAnimationFrame(quadro);
    };
    raf = requestAnimationFrame(quadro);
    return () => cancelAnimationFrame(raf);
  }, [mostrado, alvo]);

  // Texto no topo, como nos jogos; só quando passa das 3 linhas ele desce e esconde o começo.
  const caixa = useRef<HTMLDivElement>(null);
  const [transborda, setTransborda] = useState(false);
  useLayoutEffect(() => {
    const c = caixa.current, t = c?.firstElementChild as HTMLElement | null;
    if (c && t) { const v = t.offsetHeight > c.clientHeight + 1; if (v !== transborda) setTransborda(v); }
  });

  const digitando = mostrado < alvo.length;
  const quem = fala.agente ? fala.agente.replace(/^time-/, "").replace(/-/g, " ") : "atlas";
  return (
    <div className="balao" key={fala.chave}>
      <span className="balao-nome">{quem}</span>
      <div ref={caixa} className={`balao-texto${transborda ? " transborda" : ""}`}><span>{alvo.slice(0, mostrado)}{digitando && <span className="balao-cursor">▍</span>}</span></div>
      {!digitando && <span className="balao-seta" aria-hidden>▼</span>}
      <span className="sr-only" aria-live="polite">{digitando ? "" : alvo}</span>
    </div>
  );
}
