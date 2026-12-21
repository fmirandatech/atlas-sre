/**
 * Dados da Ponte.
 *  - Leitura (casos, saúde, frentes, executor, briefing): atlas-web, mesma origem (/api/...).
 *  - Orquestração (agentes, missões, aprovações, frota, transmissão): atlas-core em :8789.
 * A Ponte não executa nada: só pede, e o core decide.
 */
import { precisaReabrir, esperaParaReconectar } from "./transmissao-logica.ts";
import { useEffect, useRef, useState } from "react";

// Porta do core: o atlas-web escreve a porta publicada no index.html (meta atlas-core-porta).
import { baseDaMeta, coreDe, rotaComBase } from "./base.ts";
const PORTA_CORE = document.querySelector<HTMLMetaElement>('meta[name="atlas-core-porta"]')?.content || "8789";
/** "/<id>" atrás da entrada única; "" no acesso direto pela porta. */
export const BASE = baseDaMeta(document.querySelector<HTMLMetaElement>('meta[name="atlas-base"]')?.content);
export const CORE = coreDe(BASE, location, PORTA_CORE);
/** Caminho de uma rota do atlas-web (com a base do pacote, quando há). */
export const daWeb = (rota: string) => rotaComBase(BASE, rota);

async function pedir(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  const t = await r.text();
  let corpo: any = null;
  try { corpo = t ? JSON.parse(t) : null; } catch { corpo = t; }
  if (!r.ok) throw new Error(corpo?.erro ?? (typeof corpo === "string" ? corpo : `HTTP ${r.status}`));
  return corpo;
}

export const web = (rota: string, init?: RequestInit) => pedir(daWeb(rota), init);
export const core = (rota: string, init?: RequestInit) => pedir(`${CORE}${rota}`, init);
export const postar = (base: "web" | "core", rota: string, dados?: unknown) =>
  (base === "web" ? web : core)(rota, {
    method: "POST", headers: { "content-type": "application/json" }, body: dados === undefined ? undefined : JSON.stringify(dados),
  });

/** O que o core diz desta instalação (operador, pacotes, recursos). Pedido uma vez só. */
let sobreP: Promise<any> | null = null;
export const sobre = () => (sobreP ??= core("/sobre").catch((e) => { sobreP = null; throw e; }));
/** Rota de um recurso de pacote: sem o recurso (ex.: modo demonstração), responde null sem pedir. */
export async function webSe(recurso: string, rota: string) {
  const s = await sobre();
  return (s.recursos ?? []).includes(recurso) ? web(rota) : null;
}

/** Busca e refaz a cada `ms` (e quando `chave` muda). Erro vira mensagem, não tela branca. */
export function useDados<T>(buscar: () => Promise<T>, ms = 30000, deps: unknown[] = []) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [n, setN] = useState(0);
  // Cada busca tem um número; só a resposta da mais recente vale. Sem isso, duas atualizações seguidas
  // (aprovar um pedido e o próximo pedido chegar) podiam terminar fora de ordem e a resposta velha,
  // ainda sem o cartão novo, sobrescrevia a nova.
  const ultima = useRef(0);
  useEffect(() => {
    let ativo = true;
    const ir = () => {
      const minha = ++ultima.current;
      buscar().then((d) => { if (ativo && minha === ultima.current) { setDados(d); setErro(null); } })
        .catch((e) => { if (ativo && minha === ultima.current) setErro(e.message); });
    };
    ir();
    const t = ms ? setInterval(ir, ms) : null;
    return () => { ativo = false; if (t) clearInterval(t); };
  }, [...deps, n]);
  return { dados, erro, recarregar: () => setN((x) => x + 1) };
}

export interface Evento { id: string; missao_id: string; em: string; tipo: string; agente: string | null; dados: any; conta?: string | null; missao_estado?: string; missao_titulo?: string }

/**
 * Transmissão ao vivo do atlas-core (SSE). UMA conexão para a página toda,
 * compartilhada entre os componentes: o navegador limita conexões por servidor,
 * e duas transmissões abertas atrasavam as outras consultas ao core.
 */
type Ouvinte = { missao: number | null; f: (e: Evento) => void };
export interface Atividade { missao_id: number; agente: string | null; fase: "pensando" | "escrevendo" | "ferramenta" | "falando"; ferramenta: string | null; em: string; bloco?: number; texto?: string }
const ouvintesAtividade = new Set<{ missao: number | null; f: (a: Atividade) => void }>();
const ouvintes = new Set<Ouvinte>();
const ouvintesConexao = new Set<(c: boolean) => void>();
const ouvintesAviso = new Set<(d: { resumo: string; terminal: string; conta: string }) => void>();
/** Pedidos de aprovação sem missão (de um terminal): a casca toca o aviso. */
export function ouvirAvisos(f: (d: { resumo: string; terminal: string; conta: string }) => void): () => void {
  abrirFonte(); ouvintesAviso.add(f); return () => { ouvintesAviso.delete(f); };
}
let fonte: EventSource | null = null;
let conectadoAgora = false;
let tentativas = 0;
function abrirFonte() {
  if (fonte) return;
  const f = (fonte = new EventSource(`${CORE}/transmissao`));
  const avisar = (c: boolean) => { conectadoAgora = c; ouvintesConexao.forEach((o) => o(c)); };
  f.onopen = () => { tentativas = 0; avisar(true); };
  f.onerror = () => {
    avisar(false);
    // Resposta de erro (core reiniciando): o navegador desiste; reabrimos, esperando cada vez mais.
    if (precisaReabrir(f.readyState) && fonte === f) { fonte = null; setTimeout(abrirFonte, esperaParaReconectar(tentativas++)); }
  };
  f.addEventListener("atividade", (m) => {
    const a: Atividade = JSON.parse((m as MessageEvent).data);
    ouvintesAtividade.forEach((o) => { if (o.missao === null || Number(a.missao_id) === o.missao) o.f(a); });
  });
  f.addEventListener("aviso", (m) => { const d = JSON.parse((m as MessageEvent).data); ouvintesAviso.forEach((o) => o(d)); });
  f.addEventListener("evento", (m) => {
    const e: Evento = JSON.parse((m as MessageEvent).data);
    ouvintes.forEach((o) => { if (o.missao === null || Number(e.missao_id) === o.missao) o.f(e); });
  });
}

export function useTransmissao(missao: number | null, aoChegar: (e: Evento) => void) {
  const ref = useRef(aoChegar);
  ref.current = aoChegar;
  const [conectado, setConectado] = useState(conectadoAgora);
  useEffect(() => {
    abrirFonte();
    const o: Ouvinte = { missao, f: (e) => ref.current(e) };
    ouvintes.add(o);
    ouvintesConexao.add(setConectado);
    return () => { ouvintes.delete(o); ouvintesConexao.delete(setConectado); };
  }, [missao]);
  return conectado;
}

/** Sinais ao vivo (pensando, escrevendo, preparando ferramenta) de uma missão ou de todas. */
export function useAtividade(missao: number | null, aoChegar: (a: Atividade) => void) {
  const ref = useRef(aoChegar);
  ref.current = aoChegar;
  useEffect(() => {
    abrirFonte();
    const o = { missao, f: (a: Atividade) => ref.current(a) };
    ouvintesAtividade.add(o);
    return () => { ouvintesAtividade.delete(o); };
  }, [missao]);
}
