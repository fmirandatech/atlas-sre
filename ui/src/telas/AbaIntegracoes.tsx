/**
 * Configuração › Integrações (plano 11): o que este pacote usa e o que os agentes dele recebem.
 * Repositório (gh/glab), board, MCPs (com desligar neste pacote) e as estações do menu.
 * Mostra só nomes, hosts e estados; nunca token ou variável de ambiente.
 */
import { useEffect, useRef, useState } from "react";
import { core, postar, useDados, sobre } from "../api.ts";
import { Painel, Lampada, COR, Copiar } from "../pecas.tsx";
import { t, nomeDaEstacao } from "../vocabulario.ts";

const pedirAoImediato = (pedido: string) => location.assign(`/atlas/#missoes?agente=imediato&pedido=${encodeURIComponent(pedido)}`);
const PACOTE = (document.querySelector('meta[name="atlas-base"]')?.getAttribute("content") ?? "").replace(/^\//, "") || "este pacote";

const NOME_BOARD: Record<string, string> = { github: "issues do GitHub", gitlab: "issues do GitLab", jira: "Jira", linear: "Linear", nenhum: "nenhum (o projeto não usa board)" };
const LAMPADA_MCP: Record<string, string> = { conectado: "ok", "precisa de login": "aguardando", falhou: "falhou", conectando: "rodando", "desativado no Claude Code": "parada", "não respondeu em 15 s": "aguardando", "não verificado": "fila" };

/** As estações do menu que dependem de algo do pacote: o que fazem e como ligar. */
const ESTACOES_MENU = [
  { requer: "frota", get nome() { return nomeDaEstacao("frota"); }, faz: "os serviços com agenda do pacote (sensores, relatórios)", get ligar() { return t("aba-integracoes.frota.ligar"); } },
  { requer: "alertas", nome: "Alertas", faz: "os alertas do Grafana e os casos abertos", ligar: "a seção alertas no .atlas/pacote.yaml" },
  { requer: "esteira", nome: "Esteira", faz: "o CI e as falhas de pipeline", ligar: "um remoto do GitHub ou do GitLab na pasta, ou squads e repositórios nesta Configuração" },
  { requer: "frentes", nome: "Comunicações", faz: "as frentes de trabalho e as cobranças", ligar: "a seção frentes no .atlas/pacote.yaml" },
  { requer: "executor", nome: "Executor", faz: "as ações prontas do catálogo do pacote", ligar: "ações no catálogo do pacote" },
  { requer: "encaminhamentos", nome: "Encaminhar", faz: "encaminhar chamados para outros times", ligar: "a seção chamados, com encaminhar, no .atlas/pacote.yaml" },
  { requer: "diario", get nome() { return nomeDaEstacao("diario"); }, faz: "as notas do dia na pasta do pacote", get ligar() { return t("aba-integracoes.diario.ligar"); } },
  { requer: "briefing", nome: "Registros", faz: "os briefings e os relatórios da semana", ligar: "a seção briefing no .atlas/pacote.yaml" },
];

export function AbaIntegracoes() {
  const g = useDados<any>(() => core("/integracoes"), 0);
  // "verificar de novo" força uma verificação nova; o resto (depois de desligar) usa o que já foi verificado.
  const [atualizar, setAtualizar] = useState(0);
  const forcar = useRef(false);
  const m = useDados<any>(() => { const f = forcar.current; forcar.current = false; return core(`/integracoes/mcps${f ? "?atualizar=1" : ""}`); }, 0, [atualizar]);
  const verificarMcps = () => { forcar.current = true; setAtualizar((n) => n + 1); };
  // Enquanto a verificação roda por trás, a lista vem dos arquivos ("conectando") e se atualiza sozinha.
  useEffect(() => { if (!m.dados?.verificando) return; const t = setTimeout(() => setAtualizar((n) => n + 1), 2500); return () => clearTimeout(t); }, [m.dados]);
  const s = useDados<any>(() => sobre(), 0);
  const [msg, setMsg] = useState("");
  const [confirmar, setConfirmar] = useState<{ nome: string; desligado?: boolean; liberar?: boolean } | null>(null);
  const repo = g.dados?.repositorio, board = g.dados?.board;
  const recursos: string[] = s.dados?.recursos ?? [];
  const verificar = async () => { setMsg(""); await postar("core", "/integracoes/verificar").catch(() => {}); g.recarregar(); verificarMcps(); };
  const mudarMcp = async (nome: string, desligado: boolean) => {
    setMsg("");
    try { await postar("core", "/integracoes/mcp", { nome, desligado }); setConfirmar(null); m.recarregar(); setMsg(`MCP ${nome} ${desligado ? "desligado" : "religado"} neste pacote: vale a partir da próxima missão.`); }
    catch (e: any) { setMsg(e.message); }
  };
  const liberar = async (nome: string, liberado: boolean) => {
    setMsg("");
    try { await postar("core", "/integracoes/mcp/liberar", { nome, liberado }); setConfirmar(null); verificarMcps(); setMsg(`MCP ${nome} ${liberado ? "liberado para" : "tirado de"} as missões deste pacote: vale a partir da próxima missão.`); }
    catch (e: any) { setMsg(e.message); }
  };
  const [terminalMsg, setTerminalMsg] = useState<{ nome: string; msg: string } | null>(null);
  const abrirTerminal = async (nome: string) => { setTerminalMsg({ nome, msg: "abrindo…" }); try { const r = await postar("core", "/integracoes/terminal"); setTerminalMsg({ nome, msg: r.mensagem ?? "aberto" }); } catch (e: any) { setTerminalMsg({ nome, msg: e.message }); } };
  const terminal = g.dados?.terminal;
  /** O botão para o login: abre o terminal configurado; no modo "copiar", copia o comando. */
  const BotaoLogin = ({ nome }: { nome: string }) => terminal && terminal.modo !== "copiar"
    ? <><button className="pilula" style={{ ["--cor" as any]: COR.missao }} onClick={() => void abrirTerminal(nome)} title={`abre: ${terminal.rotulo}`}>abrir o terminal</button>{terminalMsg?.nome === nome && <span className="fraco"> {terminalMsg.msg}</span>}</>
    : <><Copiar texto={`cd '${g.dados?.pasta ?? "."}' && claude '/mcp'`} rotulo="copiar o comando" /> <span className="fraco">(para abrir direto no seu terminal, escolha um em Configuração › Atlas)</span></>;
  const escolherBoard = async (tipo: string) => { setMsg(""); try { await postar("core", "/integracoes/board", { tipo }); g.recarregar(); } catch (e: any) { setMsg(e.message); } };

  return (
    <div className="grade">
      <Painel titulo="Repositório" cor={COR.missao} classe="c6" acoes={<button className="pilula contorno" onClick={() => void verificar()}>verificar de novo</button>}>
        {!repo ? <div className="vazio">verificando…</div> : !repo.provedor ? <div className="vazio">{repo.como}.</div> : <>
          <div className="linha-lista"><Lampada estado={repo.estado === "ok" ? "ok" : repo.estado === "sem login" ? "aguardando" : "falhou"} />
            <div className="meio"><div className="titulo">{repo.provedor === "github" ? "GitHub" : "GitLab"} · <a href={repo.url} target="_blank" rel="noreferrer">{repo.url}</a></div>
              <div className="fraco pequeno">{repo.cli}: {repo.estado === "ok" ? "instalado e com login" : repo.estado === "sem login" ? "instalado, falta o login" : "não instalado"}</div></div></div>
          {repo.estado === "ausente" && <p className="pequeno">{t("aba-integracoes.cli.instala", { cli: repo.cli })} <button className="pilula" style={{ ["--cor" as any]: COR.missao }} onClick={() => pedirAoImediato(`Instale o ${repo.cli} para mim (atlas_instalar_cli).`)}>{t("aba-integracoes.pedir")}</button></p>}
          {repo.estado === "sem login" && <div className="pequeno">O login é seu: rode no terminal, siga o navegador e depois clique em "verificar de novo".<pre className="cmd">{repo.login}</pre><Copiar texto={repo.login} /></div>}
          <p className="pequeno fraco">{t("aba-integracoes.cli.pronto", { cli: repo.cli })}</p>
        </>}
      </Painel>

      <Painel titulo="Board e chamados" cor={COR.comms} classe="c6">
        {!board ? <div className="vazio">verificando…</div> : <>
          <p className="pequeno">Onde este projeto organiza o trabalho. {board.escolhido ? "Escolhido por você." : `Sem escolha, o Atlas usa ${NOME_BOARD[board.efetivo]}.`}</p>
          <div className="linha-botoes">
            {board.candidatos.map((c: string) => (
              <button key={c} className={`pilula ${board.efetivo === c ? "" : "contorno"}`} style={{ ["--cor" as any]: COR.comms }} onClick={() => void escolherBoard(c)} aria-pressed={board.efetivo === c}>{NOME_BOARD[c] ?? c}</button>
            ))}
          </div>
          <p className="pequeno fraco">Os candidatos saem do remoto do git, da seção chamados do pacote e dos MCPs (Jira, Linear). {t("aba-integracoes.board.jira")}</p>
        </>}
      </Painel>

      <Painel titulo="MCPs que os agentes deste pacote recebem" cor={COR.saude} classe="c12" acoes={<button className="pilula contorno" onClick={verificarMcps}>verificar de novo</button>}>
        <p className="pequeno">Por padrão, as missões do Atlas recebem só o MCP do Atlas e os da pasta do pacote (o .mcp.json dela). Os MCPs do seu Claude Code (do seu usuário e os locais) só entram se você liberar, pacote por pacote. Desligar e liberar valem só para as missões do Atlas neste pacote; nos outros pacotes e fora do Atlas, nada muda.</p>
        {msg && <p className="pequeno"><b>{msg}</b></p>}
        {!m.dados ? <div className="vazio">lendo os MCPs…</div> : <>
          {m.dados.verificando ? <p className="pequeno fraco">Conectando em cada servidor para ver o estado (alguns segundos); a lista se atualiza sozinha.</p>
            : !m.dados.verificado && <p className="pequeno fraco">Não deu para conectar e verificar agora; a lista abaixo vem dos arquivos de configuração.</p>}
          <div className="linha-lista"><Lampada estado="ok" /><div className="meio"><div className="titulo">atlas</div><div className="fraco pequeno">{t("aba-integracoes.mcp-atlas")}</div></div></div>
          {m.dados.itens.map((x: any) => (
            <div key={x.nome} className="linha-lista" style={x.desligado ? { opacity: 0.55 } : undefined}>
              <Lampada estado={x.desligado ? "parada" : LAMPADA_MCP[x.estado] ?? "fila"} titulo={x.desligado ? "desligado neste pacote" : x.estado} />
              <div className="meio"><div className="titulo">{x.nome}{x.desligado ? " · desligado neste pacote" : ""}</div>
                <div className="fraco pequeno">{x.estado} · origem: {x.origem}{x.alvo ? ` · ${x.alvo}` : ""}</div>
                {x.estado === "falhou" && <div className="pequeno" style={{ color: "var(--alerta)" }}>{x.erro ? `motivo: ${x.erro}` : "o servidor não informou o motivo"}</div>}
                {x.estado === "precisa de login" && !x.desligado && <div className="pequeno">As missões não conseguem fazer este login: faça você, uma vez. O terminal abre o claude na pasta do pacote já na lista de MCPs: escolha {x.nome}, autentique no navegador que abrir e volte aqui em "verificar de novo". <BotaoLogin nome={x.nome} /></div>}
                {x.estado === "desativado no Claude Code" && <div className="pequeno fraco">Desativado nesta pasta pelo Claude Code: o terminal abre o claude já na lista de MCPs; escolha {x.nome} e ative. <BotaoLogin nome={x.nome} /></div>}</div>
              {confirmar?.nome === x.nome
                ? <span className="pequeno">{confirmar.liberar === false ? "Tirar deste pacote" : confirmar.desligado ? "Desligar neste pacote" : "Religar neste pacote"}? <button className="pilula" style={{ ["--cor" as any]: COR.alerta }} onClick={() => void (confirmar.liberar === false ? liberar(x.nome, false) : mudarMcp(x.nome, !!confirmar.desligado))}>sim</button> <button className="pilula contorno" onClick={() => setConfirmar(null)}>não</button></span>
                : x.liberado ? <button className="pilula contorno" onClick={() => setConfirmar({ nome: x.nome, liberar: false })}>tirar deste pacote</button>
                : <button className="pilula contorno" onClick={() => setConfirmar({ nome: x.nome, desligado: !x.desligado })}>{x.desligado ? "religar" : "desligar aqui"}</button>}
            </div>
          ))}
          {!m.dados.itens.length && <p className="pequeno fraco">Este pacote não tem MCP de projeto (.mcp.json): os agentes recebem só o do Atlas.</p>}
          {m.dados.fora?.length > 0 && <>
            <div className="fraco pequeno" style={{ margin: "10px 0 4px" }}>Do seu Claude Code, fora das missões deste pacote (os conectores do claude.ai, como Gmail ou Drive, não dá para liberar: são da conta, sem configuração local):</div>
            {m.dados.fora.map((x: any) => (
              <div key={x.nome} className="linha-lista"><Lampada estado="parada" titulo="não entra nas missões deste pacote" />
                <div className="meio" style={{ opacity: 0.7 }}><div className="titulo">{x.nome}</div><div className="fraco pequeno">origem: {x.origem}{x.alvo ? ` · ${x.alvo}` : ""} · não entra nas missões deste pacote</div></div>
                {confirmar?.nome === x.nome && confirmar.liberar
                  ? <span className="pequeno">Liberar para as missões deste pacote? <button className="pilula" style={{ ["--cor" as any]: COR.missao }} onClick={() => void liberar(x.nome, true)}>sim</button> <button className="pilula contorno" onClick={() => setConfirmar(null)}>não</button></span>
                  : <button className="pilula contorno" onClick={() => setConfirmar({ nome: x.nome, liberar: true })}>liberar neste pacote</button>}
              </div>
            ))}
          </>}
          <p className="pequeno fraco">Outra forma de um MCP valer nas missões deste pacote é pô-lo no .mcp.json da pasta do pacote (claude mcp add --scope project, rodado nela), o que cria ou muda um arquivo no repositório do projeto.</p>
        </>}
      </Painel>

      <Painel titulo={t("aba-integracoes.estacoes.titulo", { pacote: PACOTE })} cor={COR.frota} classe="c12">
        <p className="pequeno">{t("aba-integracoes.estacoes.sempre")}</p>
        {ESTACOES_MENU.map((e) => {
          const ligada = recursos.includes(e.requer);
          return (
            <div key={e.requer} className="linha-lista">
              <Lampada estado={ligada ? "ok" : "fila"} titulo={ligada ? "ligada" : "desligada"} />
              <div className="meio"><div className="titulo">{e.nome} · {ligada ? "ligada" : "desligada"}</div>
                <div className="fraco pequeno">{e.faz}{ligada ? "" : ` · para ligar: ${e.ligar}`}</div></div>
              {!ligada && <button className="pilula contorno" onClick={() => pedirAoImediato(t("aba-integracoes.estacoes.pedido", { nome: e.nome, pacote: PACOTE }))}>{t("aba-integracoes.pedir")}</button>}
            </div>
          );
        })}
      </Painel>
    </div>
  );
}
