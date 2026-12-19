/**
 * Movimento na Ponte, no navegador: junta o tema aplicado, o "reduzir movimento" do sistema e o
 * interruptor da pessoa (guardado neste navegador) na decisão de movimento-logica.ts, marca a raiz
 * com data-movimento-ativo (sim | nao) e data-movimento-rico (sim | nao) para o CSS, e avisa quem
 * ouve. Fora do navegador (testes), fica parado e sem fundo.
 *
 * Para a aba de configuração: useEscolhaMovimento() devolve a escolha e se o sistema está pedindo
 * menos movimento; definirMovimento(true | false | null) grava (null volta ao padrão, ligado).
 */
import { useSyncExternalStore } from "react";
import { decidirMovimento, type DecisaoDoMovimento } from "./movimento-logica.ts";
import { aoMudarTema, temaAtual } from "./tema.ts";
import { CORTES } from "./layout-logica.ts";

/** Onde fica a escolha da pessoa ("1" ligado, "0" desligado; sem valor, o padrão: ligado). */
export const CHAVE_MOVIMENTO = "atlas.movimento";

const temNavegador = typeof window !== "undefined" && typeof matchMedia === "function";
const consultaReduz = temNavegador ? matchMedia("(prefers-reduced-motion: reduce)") : null;
const consultaLeve = temNavegador ? matchMedia(`(pointer: coarse), not all and (min-width: ${CORTES.tab}px)`) : null;

let webglFalhou = false;
const ouvintes = new Set<() => void>();

function lerEscolha(): boolean | null {
  try {
    const v = localStorage.getItem(CHAVE_MOVIMENTO);
    return v === "1" ? true : v === "0" ? false : null;
  } catch { return null; }
}

function calcular(): DecisaoDoMovimento {
  return decidirMovimento({
    tema: temaAtual(),
    sistemaReduz: consultaReduz?.matches ?? true,
    escolha: lerEscolha(),
    celular: consultaLeve?.matches ?? false,
    webgl: temNavegador && !webglFalhou,
  });
}

let atual: DecisaoDoMovimento = calcular();
let escolhaAtual = { escolha: lerEscolha(), sistemaReduz: consultaReduz?.matches ?? false };

function marcarRaiz(d: DecisaoDoMovimento) {
  if (typeof document === "undefined") return;
  const raiz = document.documentElement;
  raiz.setAttribute("data-movimento-ativo", d.animar ? "sim" : "nao");
  raiz.setAttribute("data-movimento-rico", d.rico ? "sim" : "nao");
}

function recalcular() {
  const nova = calcular();
  const escolha = { escolha: lerEscolha(), sistemaReduz: consultaReduz?.matches ?? false };
  const mudou = JSON.stringify(nova) !== JSON.stringify(atual) || JSON.stringify(escolha) !== JSON.stringify(escolhaAtual);
  atual = nova;
  if (mudou) escolhaAtual = escolha;
  marcarRaiz(nova);
  if (mudou) ouvintes.forEach((f) => f());
}

/** Liga a decisão ao tema, à preferência do sistema e a outras abas. Chame uma vez, depois do tema. */
export function iniciarMovimento() {
  recalcular();
  if (!temNavegador) return;
  aoMudarTema(recalcular);
  consultaReduz?.addEventListener("change", recalcular);
  consultaLeve?.addEventListener("change", recalcular);
  addEventListener("storage", (e) => { if (e.key === CHAVE_MOVIMENTO) recalcular(); });
}

/** A decisão de agora. */
export function movimentoAtual(): DecisaoDoMovimento { return atual; }

/** Avisa a cada mudança da decisão; devolve a função que para de ouvir. */
export function aoMudarMovimento(f: () => void) { ouvintes.add(f); return () => { ouvintes.delete(f); }; }

/** A decisão, para componentes React: redesenham quando ela muda. */
export function useMovimento(): DecisaoDoMovimento {
  return useSyncExternalStore(aoMudarMovimento, movimentoAtual, movimentoAtual);
}

/** O interruptor da pessoa: true liga, false desliga, null volta ao padrão (ligado). */
export function definirMovimento(ligado: boolean | null) {
  try {
    if (ligado === null) localStorage.removeItem(CHAVE_MOVIMENTO);
    else localStorage.setItem(CHAVE_MOVIMENTO, ligado ? "1" : "0");
  } catch { /* navegador sem armazenamento: vale até recarregar */ }
  recalcular();
}

/** A escolha guardada e se o sistema pede menos movimento (que vence a escolha). */
export function useEscolhaMovimento(): { escolha: boolean | null; sistemaReduz: boolean } {
  return useSyncExternalStore(aoMudarMovimento, () => escolhaAtual, () => escolhaAtual);
}

/** O fundo em 3D avisa aqui quando o WebGL falta: o fundo fica parado nesta aba. */
export function avisarFalhaWebgl() { webglFalhou = true; recalcular(); }

/**
 * Troca de área com continuidade (View Transitions): o conteúdo velho sai e o novo entra numa mola
 * curta, e o marcador da área ativa desliza até a nova. Só no movimento "rico"; sem suporte no
 * navegador, ou sem movimento, troca direto (e o CSS faz a entrada simples). `trocar` precisa
 * aplicar a mudança na hora (com flushSync, no React).
 */
export function trocarComContinuidade(trocar: () => void) {
  const doc = typeof document !== "undefined" ? (document as Document & { startViewTransition?: (f: () => void) => unknown }) : null;
  if (!atual.rico || typeof doc?.startViewTransition !== "function") { trocar(); return; }
  try { doc.startViewTransition(trocar); } catch { trocar(); }
}
