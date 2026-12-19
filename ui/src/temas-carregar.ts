/**
 * Temas na abertura e na troca: busca a lista do servidor (GET /api/temas) e, atrás da entrada, a
 * escolha da conta (/entrada/eu); registra os temas do usuário já revalidados; aplica o tema pela
 * ordem de temas-escolha.ts; e grava a escolha (na conta, ou só neste navegador sem a entrada).
 * Guarda os dados do último tema do usuário aplicado, para a próxima abertura não piscar.
 */
import { useSyncExternalStore } from "react";
import { aoMudarTema, registrarTemas, temaAtual, trocarTema, CHAVE_ARMAZEM } from "./tema.ts";
import { TEMAS_EMBUTIDOS } from "./temas/embutidos.ts";
import { BASE, web } from "./api.ts";
import { CHAVE_CONTA, CHAVE_ESCOLHA, CHAVE_TEMA_USUARIO, escolherTema, planoAoAbrir, revalidarDoServidor, temaGuardado, temasMudados, type Recusado } from "./temas-escolha.ts";
import type { Problema, Tema } from "../../src/temas/tema.ts";

export interface EstadoTemas {
  carregado: boolean;
  /** Atrás da entrada única: a escolha vai para a conta. */
  entrada: boolean;
  /** A escolha salva (da conta ou do navegador); null = o padrão da instalação. */
  salvo: string | null;
  instalacao: string | null;
  instalacaoAviso: string | null;
  pasta: string | null;
  doUsuario: Tema[];
  recusados: Recusado[];
  avisos: Record<string, Problema[]>;
  erro: string | null;
}

let estado: EstadoTemas = { carregado: false, entrada: !!BASE, salvo: null, instalacao: null, instalacaoAviso: null, pasta: null, doUsuario: [], recusados: [], avisos: {}, erro: null };
const ouvintes = new Set<() => void>();
const mudar = (m: Partial<EstadoTemas>) => { estado = { ...estado, ...m }; ouvintes.forEach((f) => f()); };
export function useEstadoTemas(): EstadoTemas {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado, () => estado);
}

/** A conta desta página (meta que o atlas-web escreve atrás da entrada); null no acesso direto. */
const CONTA = typeof document !== "undefined" ? document.querySelector<HTMLMetaElement>('meta[name="atlas-conta"]')?.content || null : null;

const ler = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

/** Dados (tema.yaml lido) de cada tema do usuário conhecido, para guardar o último aplicado. */
const dadosDoUsuario = new Map<string, unknown>();

/**
 * Antes do primeiro desenho: o último tema do usuário aplicado neste navegador, revalidado, para
 * iniciarTema() poder reaplicá-lo sem piscar enquanto a lista do servidor não chega.
 */
export function temasGuardadosDoUsuario(): Tema[] {
  // O que ficou guardado é de outra conta neste navegador: não vale para esta (nem para o primeiro desenho).
  if (CONTA && ler(CHAVE_CONTA) !== CONTA) { gravar(CHAVE_ARMAZEM, null); gravar(CHAVE_TEMA_USUARIO, null); return []; }
  const g = temaGuardado(ler(CHAVE_TEMA_USUARIO), TEMAS_EMBUTIDOS);
  if (!g) return [];
  dadosDoUsuario.set(g.tema.id, g.dados);
  return [g.tema];
}

// Cada vez que um tema do usuário é aplicado, os dados dele ficam guardados para a próxima abertura.
aoMudarTema((t, como) => {
  if (!como.previa && dadosDoUsuario.has(t.id)) gravar(CHAVE_TEMA_USUARIO, JSON.stringify({ id: t.id, dados: dadosDoUsuario.get(t.id) }));
});

/** Os ids que podem ser escolhidos agora (embutidos e do usuário aceitos). */
export function idsConhecidos(): string[] { return [...Object.keys(TEMAS_EMBUTIDOS), ...estado.doUsuario.map((t) => t.id)]; }

/** O tema que vale pela ordem, com o estado atual. */
export function temaQueVale(): string {
  return escolherTema({ entrada: estado.entrada, conta: estado.salvo, navegador: estado.salvo, instalacao: estado.instalacao }, idsConhecidos());
}

/**
 * Busca a lista e a escolha, registra e aplica (planoAoAbrir decide). Erro de rede deixa o tema que
 * já está; tema do usuário em uso cujo arquivo mudou é reaplicado com os dados novos.
 */
export async function escolherTemaAoAbrir(o: { aplicar?: boolean } = {}): Promise<void> {
  const [lista, eu] = await Promise.all([
    web("/api/temas").catch((e: Error) => { mudar({ erro: e.message }); return null; }),
    BASE ? fetch("/entrada/eu").then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null),
  ]);
  const s = revalidarDoServidor(lista, TEMAS_EMBUTIDOS);
  const novos: Array<[string, unknown]> = s.doUsuario.map((t) => [t.id, (lista?.temas ?? []).find((x: any) => x?.origem === "usuario" && x?.id === t.id)?.dados]);
  const mudados = temasMudados(dadosDoUsuario, novos);
  for (const [id, dados] of novos) dadosDoUsuario.set(id, dados);
  registrarTemas(s.doUsuario);
  const atual = temaAtual()?.id ?? null;
  const p = planoAoAbrir({
    entrada: !!BASE, listaOk: !!lista, eu: BASE ? (eu && typeof eu === "object" ? eu : null) : null, navegador: ler(CHAVE_ESCOLHA),
    salvoAntes: estado.salvo, instalacao: s.padrao, conhecidos: [...Object.keys(TEMAS_EMBUTIDOS), ...s.doUsuario.map((t) => t.id)],
    atual, mudados, aplicar: o.aplicar !== false,
  });
  mudar({ carregado: true, salvo: p.salvo, ...(lista ? { instalacao: s.padrao, instalacaoAviso: s.padraoAviso, pasta: s.pasta, doUsuario: s.doUsuario, recusados: s.recusados, avisos: s.avisos, erro: null } : {}) });
  if (p.trocarPara) trocarTema(p.trocarPara);
  // O tema na tela é do usuário e o arquivo mudou: aplica a versão nova (e só guarda se não for uma prévia).
  else if (p.reaplicar && atual) trocarTema(atual, { guardar: atual === temaQueVale() });
  // A partir daqui, o tema guardado neste navegador é desta conta (lido por public/tema-inicial.js).
  if (CONTA && eu && lista && o.aplicar !== false) gravar(CHAVE_CONTA, CONTA);
}

/** Prévia ao vivo: aplica só na tela, sem guardar no navegador. */
export function previa(id: string): boolean { return trocarTema(id, { guardar: false }); }

/** Volta ao tema que vale (desfaz a prévia). */
export function desfazerPrevia() { const id = temaQueVale(); if (temaAtual()?.id !== id) trocarTema(id); }

/**
 * Salva a escolha: na conta (atrás da entrada) ou neste navegador. null = seguir o padrão da instalação.
 * Lança com a mensagem do servidor se a conta recusar.
 */
export async function salvarEscolha(id: string | null): Promise<void> {
  if (BASE) {
    const r = await fetch("/entrada/preferencias", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tema: id }) });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.erro ?? `HTTP ${r.status}`);
  } else {
    gravar(CHAVE_ESCOLHA, id);
  }
  mudar({ salvo: id });
  // Aplica (e guarda) o tema que passa a valer: a prévia não tinha sido guardada.
  trocarTema(temaQueVale());
}
