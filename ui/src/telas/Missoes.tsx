/** Missões: despachar para um agente ou time, e o quadro por estado. */
import { mencao } from "../tripulacao.ts";
import { useArroba } from "../arroba-caixa.tsx";
import { useEffect, useRef, useState } from "react";
import { core, postar, sobre, useDados } from "../api.ts";
import { Painel, Lampada, COR, desde, ROTULO_ESTADO_MISSAO } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { useAnexos, AreaAnexos } from "../anexos.tsx";
import { useAtividade, useTransmissao } from "../api.ts";
import { rotuloFerramenta, duracao } from "../progresso-logica.ts";
import { EtiquetaEntrega } from "../entrega.tsx";
import { bipe } from "../som.ts";
import { AUTONOMIAS, ROTULO_ESFORCO } from "../../../src/core/autonomia.ts";
import { separarMissoes, filtrarRecentes, buscarChamados, type FiltroRecentes } from "../missoes-logica.ts";

// No despacho, só os modos do harness; o "auto-nao-prod" (SSH automático do portão antigo) fica fora da lista.
const ROTULO_AUTONOMIA = Object.fromEntries(Object.entries(AUTONOMIAS).filter(([k]) => k !== "auto-nao-prod"));
const ROTULO_PERFIL: Record<string, string> = { rapido: "rápido", forte: "forte", maximo: "máximo" };

/** O que a autonomia escolhida significa, numa linha (e as regras do automático, se for o caso). */
function DicaAutonomia({ autonomia }: { autonomia: string }) {
  const cfg = useDados(() => (autonomia === "auto-nao-prod" ? core("/config/automatico") : Promise.resolve(null)), 0, [autonomia]);
  if (autonomia === "plano") return <span>Investiga só lendo e entrega um plano; você aprova e ele executa, perguntando como no modo padrão.</span>;
  if (autonomia === "leitura") return <span>Lê, busca e investiga; não edita arquivos nem roda comandos que mudam algo.</span>;
  if (autonomia === "propoe") return <span>{t("missoes.autonomia.propoe")}</span>;
  if (autonomia === "aceita-edicoes") return <span>Edita arquivos da pasta sem perguntar; comandos no terminal continuam pedindo permissão.</span>;
  if (autonomia === "auto") return <span>Um classificador do próprio Claude decide o que é seguro rodar sozinho e o que precisa perguntar.</span>;
  if (autonomia === "livre") return <span style={{ color: "var(--alerta-claro)" }}>Roda comandos e edita arquivos sem perguntar nada. Tudo fica registrado na trilha da missão.</span>;
  const a = cfg.dados?.atual;
  if (!a) return <span>lendo as regras…</span>;
  if (!a.ligado) return <span style={{ color: "var(--aguardo)" }}>A aprovação automática está desligada na Configuração: vai pedir tudo, como em "propor ações". <a href="#configuracao">ligar</a></span>;
  return <span>Aprova sozinho só em host não produtivo do inventário: {a.comandos.length} comando(s) da lista{a.catalogo ? " e as ações do catálogo" : ""}. Produção, protegido e GitLab, GitOps ou Vault sempre pedem. <a href="#configuracao" title={a.comandos.join("\n")}>ver regras</a></span>;
}

/**
 * Missão já pronta a partir de um item com contexto (alerta, caso, host, frente): o pedido é este,
 * e o operador só acrescenta uma instrução extra, se quiser.
 */
export interface MissaoPronta { titulo: string; pedido: string; resumo: string; agente?: string; autonomia?: string }

export function Despachar({ aoCriar, contexto, inicial, compacto, refPedido, pronta }: {
  /** Despacho sem prompt: o contexto do item já instrui a missão; a caixa vira instrução extra opcional. */
  pronta?: MissaoPronta;
  aoCriar?: (id: number) => void; contexto?: { tipo: string; ref: string };
  /** Barra de comando do topo da estação: uma linha, o resto em "mais opções". */
  compacto?: boolean; refPedido?: React.RefObject<HTMLTextAreaElement | null>;
  /** Pedido já escrito (ex.: follow-up de chamado), editável antes de despachar. */
  inicial?: { pedido: string; titulo?: string; origem?: string; agente?: string; autonomia?: string };
}) {
  const ag = useDados(() => core("/agentes"), 0);
  const [pedido, setPedido] = useState(inicial?.pedido ?? "");
  // O @ do pedido: sugestões de caminho, como na conversa. Sem ref de fora (despacho completo), usa a própria.
  const refPropria = useRef<HTMLTextAreaElement>(null);
  const caixaPedido = refPedido ?? refPropria;
  const arroba = useArroba(caixaPedido, pedido, setPedido);
  const mudouPedido = (e: React.ChangeEvent<HTMLTextAreaElement>) => { setPedido(e.target.value); arroba.olhar(e.target.value, e.target.selectionStart ?? e.target.value.length); };
  const [agente, setAgente] = useState(inicial?.agente ?? pronta?.agente ?? "atlas");
  const [motor, setMotor] = useState("");
  const [autonomia, setAutonomia] = useState(inicial?.autonomia ?? pronta?.autonomia ?? "propoe");
  const [teto, setTeto] = useState("3");
  const [perfil, setPerfil] = useState("");
  const [esforco, setEsforco] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ax = useAnexos();
  const agentes = ag.dados?.agentes ?? [];
  const motores = ag.dados?.motores ?? [];
  const escolhido = agentes.find((a: any) => a.id === agente);
  const motorSel = motores.find((m: any) => m.id === (motor || ag.dados?.motor_padrao));

  const enviar = async () => {
    if (!pedido.trim() && !pronta) { setErro("Escreva o que a missão deve fazer."); return; }
    if (ax.enviando) { setErro("Espere os anexos terminarem de subir."); return; }
    setEnviando(true); setErro(null);
    try {
      // "@revisor olha o MR 12": a menção no começo escolhe o agente da tripulação.
      const men = mencao(pedido, (ag.dados?.agentes ?? []).map((a: any) => a.id));
      const texto = men ? men.texto : pedido;
      const pedidoFinal = pronta ? `${pronta.pedido}${texto.trim() ? `\n\nInstrução do operador: ${texto.trim()}` : ""}` : texto;
      const r = await postar("core", "/missoes", {
        pedido: pedidoFinal, agente: men?.agente ?? agente, motor: motor || undefined, autonomia, teto_usd: Number(teto) || undefined,
        contexto_tipo: contexto?.tipo, contexto_ref: contexto?.ref, titulo: inicial?.titulo ?? pronta?.titulo, origem: inicial?.origem ?? (pronta ? "alerta" : undefined),
        anexos: ax.ids, perfil: perfil || undefined, esforco: esforco || undefined,
      });
      setPedido(""); ax.limpar(); aoCriar?.(r.id);
    } catch (e: any) { setErro(e.message); } finally { setEnviando(false); }
  };

  const [maisOpcoes, setMaisOpcoes] = useState(false);
  if (compacto) {
    const linhas = Math.min(8, Math.max(2, pedido.split("\n").length + Math.floor(pedido.length / 140)));
    return (
      <div className="comando-missao">
        <AreaAnexos a={ax}>
          {arroba.lista}
          <div className="comando-linha">
            <textarea ref={caixaPedido} rows={linhas} value={pedido} onChange={mudouPedido} onBlur={arroba.saiu} onPaste={ax.aoColar} aria-label="pedido da missão"
              onKeyDown={(e) => { if (e.nativeEvent.isComposing || arroba.tecla(e)) return; if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void enviar(); } }}
              placeholder="Ex.: Descubra por que o /var do web-01 cresce e proponha a correção. Pode colar um print aqui (Ctrl+V)." />
            <div className="comando-controles">
              <select value={agente} onChange={(e) => setAgente(e.target.value)} aria-label="quem executa" title={escolhido?.descricao}>
                {["geral", "time", "papel"].map((t) => (
                  <optgroup key={t} label={t === "geral" ? "Geral" : t === "time" ? "Times" : "Papéis"}>
                    {agentes.filter((a: any) => a.tipo === t).map((a: any) => <option key={a.id} value={a.id}>{a.nome}</option>)}
                  </optgroup>
                ))}
              </select>
              <select value={autonomia} onChange={(e) => setAutonomia(e.target.value)} aria-label="autonomia" className={autonomia === "livre" ? "modo-livre" : undefined}
                title={autonomia === "livre" ? "o agente roda comandos e edita arquivos sem perguntar; tudo fica na trilha" : undefined}>
                {Object.entries(ROTULO_AUTONOMIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={enviando || ax.enviando} onClick={enviar}>
                {enviando ? t("missoes.despachar.enviando") : ax.enviando ? "anexos…" : `${t("missoes.despachar.curto")}${ax.ids.length ? ` (${ax.ids.length} anexo${ax.ids.length > 1 ? "s" : ""})` : ""}`}</button>
              <button type="button" className="mais-opcoes" aria-expanded={maisOpcoes} onClick={() => setMaisOpcoes(!maisOpcoes)}>{maisOpcoes ? "menos" : "mais opções"}</button>
            </div>
          </div>
        </AreaAnexos>
        {maisOpcoes && <div className="comando-opcoes">
          <label className="campo">Motor
            <select value={motor} onChange={(e) => setMotor(e.target.value)}>
              <option value="">padrão ({ag.dados?.motor_padrao ?? "claude"})</option>
              {motores.map((m: any) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select>
          </label>
          <label className="campo">Teto de custo (US$, trava)
            <input type="number" min="0.1" step="0.5" value={teto} onChange={(e) => setTeto(e.target.value)} />
          </label>
          <label className="campo">Modelo
            <select value={perfil} onChange={(e) => setPerfil(e.target.value)}>
              <option value="">o do agente{escolhido?.perfil ? ` (${ROTULO_PERFIL[escolhido.perfil] ?? escolhido.perfil})` : ""}</option>
              {(motorSel?.perfis ?? ["rapido", "forte", "maximo"]).map((p: string) => <option key={p} value={p}>{ROTULO_PERFIL[p] ?? p}{motorSel?.modelos?.[p] ? ` (${motorSel.modelos[p]})` : ""}</option>)}
            </select>
          </label>
          <label className="campo" title="Mais raciocínio custa mais e demora mais">Raciocínio
            <select value={esforco} onChange={(e) => setEsforco(e.target.value)}>
              <option value="">padrão</option>
              {Object.entries(ROTULO_ESFORCO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <div className="pequeno fraco" style={{ alignSelf: "end" }}>
            {escolhido?.descricao}{escolhido?.subagentes?.length ? ` Time: ${escolhido.subagentes.join(", ")}.` : ""} Ações no ambiente sempre passam pelo portão.
          </div>
        </div>}
        <div className="pequeno fraco dica-autonomia"><DicaAutonomia autonomia={autonomia} /></div>
        {erro && <div className="pequeno" style={{ color: "var(--alerta)", marginTop: 4 }}>{erro}</div>}
      </div>
    );
  }

  return (
    <div className="formulario">
      {pronta && <div className="largo missao-pronta">
        <div className="rotulo">missão pronta</div>
        <div>{pronta.resumo}</div>
        <div className="fraco pequeno" style={{ marginTop: 4 }}>O agente recebe o contexto completo deste item; não é preciso escrever nada. Se quiser, acrescente uma instrução abaixo.</div>
      </div>}
      <div className="campo largo"><span>{pronta ? "Instrução extra (opcional)" : "Missão"}</span>
        <AreaAnexos a={ax}>
          {arroba.lista}
          <textarea ref={caixaPedido} rows={pronta ? 2 : inicial ? 10 : 3} value={pedido} onChange={mudouPedido} onBlur={arroba.saiu} onPaste={ax.aoColar} aria-label="pedido da missão"
            onKeyDown={(e) => { if (!e.nativeEvent.isComposing) arroba.tecla(e); }}
            placeholder={pronta ? "Ex.: foque no último deploy; não mexa no banco. Pode colar um print (Ctrl+V)." : "Ex.: Descubra por que o /var do web-01 cresce e proponha a correção. Cole um print aqui com Ctrl+V."} />
        </AreaAnexos>
      </div>
      <label className="campo">Quem executa
        <select value={agente} onChange={(e) => setAgente(e.target.value)}>
          {["geral", "time", "papel"].map((t) => (
            <optgroup key={t} label={t === "geral" ? "Geral" : t === "time" ? "Times" : "Papéis"}>
              {agentes.filter((a: any) => a.tipo === t).map((a: any) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="campo">Motor
        <select value={motor} onChange={(e) => setMotor(e.target.value)}>
          <option value="">padrão ({ag.dados?.motor_padrao ?? "claude"})</option>
          {motores.map((m: any) => <option key={m.id} value={m.id}>{m.nome}</option>)}
        </select>
      </label>
      <label className="campo">Autonomia{autonomia === "livre" && <span className="aviso-livre"> · sem perguntar: comandos e edições rodam direto</span>}
        <select value={autonomia} onChange={(e) => setAutonomia(e.target.value)} className={autonomia === "livre" ? "modo-livre" : undefined}>
          {Object.entries(ROTULO_AUTONOMIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className="campo">Teto de custo (US$, trava)
        <input type="number" min="0.1" step="0.5" value={teto} onChange={(e) => setTeto(e.target.value)} />
      </label>
      <label className="campo">Modelo
        <select value={perfil} onChange={(e) => setPerfil(e.target.value)}>
          <option value="">o do agente{escolhido?.perfil ? ` (${ROTULO_PERFIL[escolhido.perfil] ?? escolhido.perfil})` : ""}</option>
          {(motorSel?.perfis ?? ["rapido", "forte", "maximo"]).map((p: string) => <option key={p} value={p}>{ROTULO_PERFIL[p] ?? p}{motorSel?.modelos?.[p] ? ` (${motorSel.modelos[p]})` : ""}</option>)}
        </select>
      </label>
      <label className="campo" title="Mais raciocínio custa mais e demora mais">Raciocínio
        <select value={esforco} onChange={(e) => setEsforco(e.target.value)}>
          <option value="">padrão</option>
          {Object.entries(ROTULO_ESFORCO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <div className="largo pequeno fraco"><DicaAutonomia autonomia={autonomia} /></div>
      <div className="largo pequeno fraco">
        {escolhido?.descricao}
        {escolhido?.subagentes?.length ? ` Time: ${escolhido.subagentes.join(", ")}.` : ""}
        {motorSel && ` Motor ${motorSel.nome}: ${[motorSel.capacidades.intervir && "aceita intervenção", motorSel.capacidades.retomarNoTerminal && "continua no terminal", motorSel.capacidades.custo && "informa custo"].filter(Boolean).join(", ")}.`}
        {" "}Ações no ambiente sempre passam pelo portão: você aprova cada host e cada mudança.
        {contexto && !pronta && ` Contexto: ${contexto.tipo} ${contexto.ref}.`}
      </div>
      <div className="largo" style={{ display: "flex", justifyContent: "flex-end", gap: 8, alignItems: "center" }}>
        {erro && <span style={{ color: "var(--alerta)" }}>{erro}</span>}
        <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={enviando || ax.enviando} onClick={enviar}>{enviando ? t("missoes.despachar.enviando") : ax.enviando ? "enviando anexos…" : `${t("missoes.despachar.botao")}${ax.ids.length ? ` com ${ax.ids.length} anexo${ax.ids.length > 1 ? "s" : ""}` : ""}`}</button>
      </div>
    </div>
  );
}

// ---- chamados em seu nome: cada um vira uma missão de follow-up pronta para despachar ----

type Filtro = "comigo" | "outro" | "todos";

function ChamadosMeus({ missoes, aoMudar }: { missoes: any[]; aoMudar: () => void }) {
  const d = useDados(() => core("/chamados/meus"), 120000);
  const [filtro, setFiltro] = useState<Filtro>("comigo");
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirmar, setConfirmar] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const todos: any[] = d.dados?.chamados ?? [];
  const teto: number = d.dados?.teto_usd ?? 3;
  const ativa = new Map<string, any>(missoes.filter((m) => m.contexto_tipo === "chamado" && ["fila", "rodando", "aguardando"].includes(m.estado)).map((m) => [m.contexto_ref, m]));
  const lista = buscarChamados(todos.filter((c) => filtro === "todos" || c.bola.com === filtro), busca);
  const hoje = new Date().toISOString().slice(0, 10);
  const semFollowupHoje = todos.filter((c) => c.bola.com === "comigo" && !ativa.has(c.key) && (!c.ultimoFollowup || c.ultimoFollowup.quando.slice(0, 10) !== hoje));
  const alternar = (k: string) => setSel((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const conta = (f: Filtro) => (f === "todos" ? todos.length : todos.filter((c) => c.bola.com === f).length);

  const despachar = async (cs: any[]) => {
    setOcupado(true); setMsg(null);
    let ok = 0, ja = 0, erros: string[] = [], ultimo = 0;
    for (const c of cs) {
      try { const r = await postar("core", "/missoes", c.missao); ok++; ultimo = r.id; }
      catch (e: any) { if (/já existe a missão/.test(e.message)) ja++; else erros.push(`${c.key}: ${e.message}`); }
    }
    setOcupado(false); setConfirmar(false); setSel(new Set()); aoMudar();
    setMsg(cs.length === 1 && ok === 1 ? t("missoes.followup.um", { chave: cs[0].key, missao: ultimo })
      : `${t("missoes.followup.varios", { n: ok })}${ja ? `, ${ja} já tinha(m) missão em andamento` : ""}${erros.length ? `. Erros: ${erros.join("; ")}` : ""}.`);
  };
  const escolhidos = todos.filter((c) => sel.has(c.key) && !ativa.has(c.key));

  return (
    <Painel titulo={`Chamados em seu nome (${todos.length})`} cor={COR.missao} classe="coluna-missoes"
      acoes={<span className="ajuda" title="Cada chamado atribuído a você no Jira tem uma missão de follow-up pronta: situação, próximo passo, comentário para colar, mensagem de Teams e, se for o caso, a proposta de encaminhar ou fechar. Nada é postado nem transferido sem você.">?</span>}>
      <div className="coluna-topo">
        <div className="grupo-filtro">
          {(["comigo", "outro", "todos"] as Filtro[]).map((f) => (
            <button key={f} className={`chip ${filtro === f ? "on" : ""}`} style={{ ["--cor" as any]: COR.missao }} onClick={() => setFiltro(f)}>
              {f === "comigo" ? "bola comigo" : f === "outro" ? "com outra pessoa" : "todos"}<span className="n">{conta(f)}</span></button>))}
          <button className="chip icone-atualizar" title="ler de novo no Jira" aria-label="atualizar" onClick={async () => { await core("/chamados/meus?atualizar=1"); d.recarregar(); }}>↻</button>
        </div>
        <input className="busca-coluna" placeholder="buscar chave ou título" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="buscar chamado" />
        {semFollowupHoje.length > 0 && <button className="link-lote" onClick={() => { setSel(new Set(semFollowupHoje.map((c) => c.key))); setConfirmar(false); }}>
          selecionar os {semFollowupHoje.length} com a bola comigo sem follow-up hoje</button>}
        {msg && <div className="aviso" style={{ margin: "6px 0 0" }}>{msg}</div>}
        {d.erro && <div className="aviso erro">Não consegui ler seus chamados: {d.erro}</div>}
      </div>
      <div className="coluna-rolagem">
        {lista.map((c) => {
          const m = ativa.get(c.key);
          const exp = aberto === c.key;
          return (
            <div key={c.key} className={`chamado-compacto ${sel.has(c.key) ? "marcado" : ""} ${exp ? "aberto" : ""}`}>
              <div className="cabeca" onClick={() => setAberto(exp ? null : c.key)} role="button" tabIndex={0} aria-expanded={exp}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberto(exp ? null : c.key); } }}>
                <input type="checkbox" aria-label={`selecionar ${c.key}`} checked={sel.has(c.key)} disabled={!!m} onClick={(e) => e.stopPropagation()} onChange={() => alternar(c.key)} />
                <Lampada estado={c.bola.com === "comigo" ? "aguardando" : "fila"} titulo={c.bola.com === "comigo" ? "a bola está com você" : `esperando ${c.bola.quem}`} />
                <a className="dado chave" href={c.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{c.key}</a>
                <span className="tit" title={c.titulo}>{c.titulo}</span>
                <span className="dias fraco" title={c.bola.com === "comigo" ? "bola com você há" : `esperando ${c.bola.quem} há`}>{Math.round(c.dias)} d</span>
                {m ? <a className="etiqueta" href={`#missao-${m.id}`} onClick={(e) => e.stopPropagation()} style={{ ["--cor" as any]: COR.saude, textDecoration: "none" }}>#{m.id} {ROTULO_ESTADO_MISSAO[m.estado]}</a>
                  : <button className="pilula pequena" style={{ ["--cor" as any]: COR.missao }} disabled={ocupado} onClick={(e) => { e.stopPropagation(); void despachar([c]); }}>follow-up</button>}
              </div>
              {exp && <div className="detalhe">
                <div className="fraco pequeno">
                  {c.status} · {c.bola.com === "comigo" ? "bola com você" : `esperando ${c.bola.quem}`} há {Math.round(c.dias)} dia{Math.round(c.dias) === 1 ? "" : "s"}
                  {" · "}{c.ultimoFollowup ? <>último follow-up: <a href={`#missao-${c.ultimoFollowup.id}`}>missão {c.ultimoFollowup.id}</a> {desde(c.ultimoFollowup.quando)}</> : "nunca teve follow-up"}
                </div>
                {c.frente?.proximo_passo && <div className="pequeno" style={{ marginTop: 4 }}><b>Próximo passo:</b> {c.frente.proximo_passo}</div>}
                {!m && <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={ocupado} onClick={() => despachar([c])}>{t("missoes.followup.botao")}</button>
                  <button className="pilula contorno" onClick={() => { bipe("aba"); setEditando(editando === c.key ? null : c.key); }}>{editando === c.key ? "fechar" : "editar antes"}</button>
                </div>}
                {editando === c.key && <div style={{ marginTop: 8 }}>
                  <Despachar contexto={{ tipo: "chamado", ref: c.key }} inicial={c.missao} aoCriar={(id) => { location.hash = `missao-${id}`; }} />
                </div>}
              </div>}
            </div>
          );
        })}
        {!lista.length && !d.erro && <div className="vazio">{d.dados ? (busca ? "Nenhum chamado com essa busca." : "Nenhum chamado neste filtro.") : "lendo seus chamados no Jira…"}</div>}
      </div>
      {sel.size > 0 && <div className="lote-barra">
        {confirmar && escolhidos.length > 0 ? <>
          <span>{t("missoes.followup.confirmar", { n: escolhidos.length, s: escolhidos.length > 1 ? "s" : "", teto: (escolhidos.length * teto).toFixed(2) })}</span>
          <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={ocupado} onClick={() => despachar(escolhidos)}>{ocupado ? t("missoes.despachar.enviando") : "confirmar"}</button>
          <button className="pilula contorno" disabled={ocupado} onClick={() => setConfirmar(false)}>voltar</button>
        </> : <>
          <span><b>{escolhidos.length}</b> selecionado{escolhidos.length === 1 ? "" : "s"} · teto até US$ {(escolhidos.length * teto).toFixed(2)}</span>
          <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={!escolhidos.length} onClick={() => setConfirmar(true)}>{t("missoes.despachar.curto")}</button>
          <button className="pilula contorno" onClick={() => { setSel(new Set()); setConfirmar(false); }}>limpar</button>
        </>}
      </div>}
    </Painel>
  );
}

/** Linha ao vivo do cartão: pulso, cronômetro e o que o agente faz agora. */
function AgoraNoCartao({ missao }: { missao: any }) {
  const [t, setT] = useState(Date.now());
  const [faz, setFaz] = useState<string>("trabalhando");
  useEffect(() => { const i = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(i); }, []);
  useAtividade(Number(missao.id), (a) => setFaz(`${a.agente ? `${a.agente}: ` : ""}${a.fase === "ferramenta" ? rotuloFerramenta(a.ferramenta ?? "") : a.fase === "escrevendo" ? "escrevendo" : "pensando"}`));
  useTransmissao(Number(missao.id), (e) => { if (e.tipo === "ferramenta") setFaz(`${e.agente && e.agente !== missao.agente ? `${e.agente}: ` : ""}${rotuloFerramenta(e.dados?.nome, e.dados?.entrada)}`); });
  return (
    <div className="cartao-agora pequeno"><span className="ao-vivo"><i /></span><span className="dado">{duracao(t - new Date(missao.iniciada_em ?? missao.criada_em).getTime())}</span><span className="faz">{faz}</span></div>
  );
}

/** Quadro: em andamento (aguardando você primeiro) e as recentes, uma linha por missão. */
function Quadro({ lista, erro }: { lista: any[]; erro: string | null }) {
  const { andamento, recentes } = separarMissoes(lista);
  const [filtro, setFiltro] = useState<FiltroRecentes>("todas");
  const [quantas, setQuantas] = useState(15);
  const rec = filtrarRecentes(recentes, filtro);
  const cor = (e: string) => (e === "aguardando" ? "var(--aguardo)" : e === "rodando" ? COR.saude : "var(--texto-fraco)");
  return (
    <Painel titulo={`Missões${andamento.length ? ` · ${andamento.length} em andamento` : ""}`} cor={COR.missao} classe="coluna-missoes">
      <div className="coluna-rolagem">
        {erro && <div className="aviso erro">Não consegui falar com o atlas-core: {erro}</div>}
        <h3 className="subtitulo-coluna">Em andamento</h3>
        {/* Os cartões em andamento ganham colunas quando a coluna é larga (tela larga e ultrawide). */}
        {andamento.length ? <div className="lista-cartoes andamento-cartoes">{andamento.map((m) => (
          <div key={m.id} className={`cartao ${m.estado === "aguardando" ? "pedindo" : ""}`} style={{ ["--cor" as any]: cor(m.estado) }} onClick={() => { location.hash = `missao-${m.id}`; }}
            role="link" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") location.hash = `missao-${m.id}`; }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Lampada estado={m.estado} /><span className="titulo" style={{ fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.titulo}</span>
              <span className="etiqueta" style={{ ["--cor" as any]: cor(m.estado) }}>{m.fase === "plano-pronto" ? "plano para aprovar" : ROTULO_ESTADO_MISSAO[m.estado]}</span>
            </div>
            <div className="fraco pequeno">#{m.id} · {m.agente} · {desde(m.criada_em)}</div>
            {m.pendentes > 0 && <div className="etiqueta" style={{ ["--cor" as any]: "var(--aguardo)", marginTop: 4 }}>{m.pendentes} aprovação pendente: abrir para decidir</div>}
            {m.estado === "rodando" && <AgoraNoCartao missao={m} />}
          </div>
        ))}</div> : <div className="vazio pequeno">Nenhuma missão em andamento.</div>}
        <div className="subtitulo-coluna" style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12 }}>
          <h3 style={{ margin: 0 }}>Recentes</h3>
          {(["todas", "concluidas", "falhas"] as FiltroRecentes[]).map((f) => (
            <button key={f} className={`chip ${filtro === f ? "on" : ""}`} style={{ ["--cor" as any]: COR.missao }} onClick={() => setFiltro(f)}>{f === "todas" ? "todas" : f === "concluidas" ? "concluídas" : "falhas"}</button>))}
        </div>
        <div className="recentes">
          {rec.slice(0, quantas).map((m) => (
            <a key={m.id} className="recente" href={`#missao-${m.id}`}>
              <Lampada estado={m.estado === "concluida" ? "ok" : "crit"} />
              <span className="dado fraco">#{m.id}</span>
              <span className="tit" title={m.titulo}>{m.titulo}</span>
              {m.entrega && <EtiquetaEntrega entrega={m.entrega} curta />}
              <span className="fraco pequeno quando">{m.agente} · {desde(m.terminada_em ?? m.criada_em)}</span>
            </a>
          ))}
          {rec.length > quantas && <button className="link-lote" onClick={() => setQuantas(quantas + 20)}>ver mais ({rec.length - quantas})</button>}
          {!rec.length && <div className="vazio pequeno">Nada aqui.</div>}
        </div>
      </div>
    </Painel>
  );
}

export function Missoes({ agente, pedido }: { agente?: string | null; pedido?: string | null } = {}) {
  const mis = useDados(() => core("/missoes"), 8000);
  const sob = useDados(() => sobre(), 0);
  const temChamados = (sob.dados?.recursos ?? []).includes("chamados");
  const lista = mis.dados ?? [];
  const pedidoRef = useRef<HTMLTextAreaElement | null>(null);
  const [aviso, setAviso] = useState<number | null>(null);
  const [aba, setAba] = useState<"missoes" | "chamados">("missoes");
  // "/" leva à caixa do pedido (fora de campos de texto).
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? "") || (e.target as HTMLElement)?.isContentEditable) return;
      e.preventDefault(); pedidoRef.current?.focus();
    };
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  }, []);
  return (
    <div className="missoes-tela">
      <div className="missoes-comando">
        <header className="comando-cab">
          <h2>Nova missão</h2>
          <span className="fraco pequeno">Descreva o que precisa. O agente trabalha na pasta do pacote como o Claude Code no seu terminal; o que precisar de permissão aparece aqui.</span>
          <span className="atalhos dica-teclado" aria-hidden><kbd>/</kbd> escrever · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> {t("missoes.despachar.curto")}</span>
        </header>
        <Despachar key={agente ?? "-"} compacto refPedido={pedidoRef} inicial={agente || pedido ? { pedido: pedido ?? "", agente: agente ?? "atlas" } : undefined} aoCriar={(id) => { setAviso(id); bipe("janela"); mis.recarregar(); }} />
        {aviso && <div className="aviso" style={{ margin: "6px 0 0", display: "flex", gap: 8, alignItems: "center" }}>
          {t("missoes.aviso.criada", { n: aviso })} <a href={`#missao-${aviso}`}>abrir</a><button className="link-lote" onClick={() => setAviso(null)}>ok</button></div>}
      </div>
      {temChamados && <div className="missoes-abas" role="tablist">
        <button role="tab" aria-selected={aba === "missoes"} className={`chip ${aba === "missoes" ? "on" : ""}`} style={{ ["--cor" as any]: COR.missao }} onClick={() => setAba("missoes")}>missões</button>
        <button role="tab" aria-selected={aba === "chamados"} className={`chip ${aba === "chamados" ? "on" : ""}`} style={{ ["--cor" as any]: COR.missao }} onClick={() => setAba("chamados")}>chamados em seu nome</button>
      </div>}
      <div className={`missoes-colunas mostra-${aba} ${temChamados ? "" : "uma"}`}>
        <div className="col-missoes"><Quadro lista={lista} erro={mis.erro} /></div>
        {temChamados && <div className="col-chamados"><ChamadosMeus missoes={lista} aoMudar={mis.recarregar} /></div>}
      </div>
    </div>
  );
}
