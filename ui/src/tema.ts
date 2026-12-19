/**
 * Aplicação do tema na Ponte: escreve as variáveis CSS e os atributos data-* na raiz, entrega o
 * vocabulário e o som de início, guarda o último tema aplicado no navegador (o
 * public/tema-inicial.js o reaplica antes do primeiro desenho) e avisa quem estiver ouvindo.
 * A parte que monta variáveis e atributos é pura (testada e usada pelo vite.config.ts para o
 * index.html já sair com o tema inicial); a parte do DOM só roda no navegador.
 */
import { useSyncExternalStore } from "react";
import { CHAVES_COR, FONTES, misturar, comAlfa, type ChaveCor, type Tema } from "../../src/temas/tema.ts";
import { definirVocabulario } from "./vocabulario.ts";

export { TEMA_INICIAL } from "../../src/temas/tema.ts";
export type { Tema };

/** Onde fica o último tema aplicado (lido também por public/tema-inicial.js). */
export const CHAVE_ARMAZEM = "atlas.tema.aplicado";

/** Chave de cor do tema.yaml -> variável CSS (os nomes de dentro não mudaram com os temas). */
const VARIAVEL: Record<ChaveCor, string> = {
  fundo: "--casco", painel: "--painel", "painel-2": "--painel-2", linha: "--linha", texto: "--texto",
  "texto-fraco": "--texto-fraco", acento: "--frota", missao: "--missao", saude: "--saude", alerta: "--alerta",
  comunicacao: "--comms", ok: "--ok", aguardo: "--aguardo", producao: "--producao", "nao-producao": "--nao-producao",
  "sobre-cor": "--sobre-cor", campo: "--campo", sombra: "--sombra", brilho: "--brilho", informacao: "--informacao",
  "agente-1": "--agente-1", "agente-2": "--agente-2", "agente-3": "--agente-3", "agente-4": "--agente-4",
  "agente-5": "--agente-5", "agente-6": "--agente-6", "agente-7": "--agente-7", "agente-8": "--agente-8",
};

/** As variáveis CSS do tema, prontas para a raiz. */
export function variaveisDoTema(tema: Tema): Record<string, string> {
  const v: Record<string, string> = {};
  for (const k of CHAVES_COR) v[VARIAVEL[k]] = tema.cores[k];
  v["--rotulo"] = FONTES[tema.fontes.rotulo];
  v["--dado"] = FONTES[tema.fontes.dado];
  v["--raio"] = `${tema.formas.raio}px`;
  v["--movimento-intensidade"] = String(tema.movimento.intensidade);
  return v;
}

/** Os atributos data-* da raiz, que escolhem as variantes de forma e de movimento no CSS. */
export function atributosDoTema(tema: Tema): Record<string, string> {
  return {
    "data-tema": tema.id,
    "data-moldura": tema.formas.moldura,
    "data-transicao": tema.formas.transicao,
    "data-relogio": tema.formas.relogio,
    "data-caixa-rotulos": tema.formas.caixaRotulos,
    "data-movimento": tema.movimento.fundo,
    "data-entrada-paineis": tema.movimento.entradaPaineis ? "sim" : "nao",
  };
}

/** O bloco :root { ... } com as variáveis do tema (o index.html sai com o do tema inicial). */
export function cssDaRaiz(tema: Tema): string {
  return `:root{${Object.entries(variaveisDoTema(tema)).map(([k, v]) => `${k}:${v}`).join(";")}}`;
}

// ---- estado: o tema aplicado e os temas conhecidos ---------------------------------------

const conhecidos = new Map<string, Tema>();
let atual: Tema | null = null;
/** Como o tema foi aplicado: previa = só na tela, sem gravar no navegador (o seletor, antes de salvar). */
export interface ComoAplicou { previa: boolean }
const ouvintes = new Set<(tema: Tema, como: ComoAplicou) => void>();
let somDoTema: ((ligado: boolean) => void) | null = null;

/** Registra temas que podem ser escolhidos (os embutidos; depois, os do usuário vindos do servidor). */
export function registrarTemas(temas: Iterable<Tema>) { for (const t of temas) conhecidos.set(t.id, t); }
export function temasConhecidos(): Tema[] { return [...conhecidos.values()]; }
export function temaAtual(): Tema | null { return atual; }

/** Quem cuida do som recebe aqui o "de início" do tema (som.ts). */
export function aoDefinirSomDoTema(f: (ligado: boolean) => void) { somDoTema = f; if (atual) f(atual.som.deInicio === "ligado"); }

/** Avisa a cada troca de tema; devolve a função que para de ouvir. */
export function aoMudarTema(f: (tema: Tema, como: ComoAplicou) => void) { ouvintes.add(f); return () => { ouvintes.delete(f); }; }

/** O tema aplicado, para componentes React: redesenham quando o tema muda. */
export function useTema(): Tema | null {
  return useSyncExternalStore((f) => aoMudarTema(() => f()), temaAtual, temaAtual);
}

/** Uma cor do tema aplicado, em hex (para o que não lê CSS: three.js, canvas, SVG em data URI). */
export function cor(chave: ChaveCor): string | null { return atual?.cores[chave] ?? null; }
export { misturar, comAlfa };

/** As cores dos brasões dos agentes sem cor própria (agente-1 a agente-8 do tema). */
export function paletaDosAgentes(): string[] {
  if (!atual) return [];
  const t = atual;
  return ([1, 2, 3, 4, 5, 6, 7, 8] as const).map((i) => t.cores[`agente-${i}`]);
}

/**
 * Aplica um tema já validado: raiz, vocabulário, som e armazenamento; avisa quem ouve.
 * Fora do navegador (testes), só troca o estado.
 */
export function aplicarTema(tema: Tema, o: { guardar?: boolean } = {}) {
  const guardar = o.guardar !== false;
  atual = tema;
  definirVocabulario(tema.vocabulario);
  somDoTema?.(tema.som.deInicio === "ligado");
  if (typeof document !== "undefined") {
    const raiz = document.documentElement;
    for (const [k, v] of Object.entries(variaveisDoTema(tema))) raiz.style.setProperty(k, v);
    for (const [k, v] of Object.entries(atributosDoTema(tema))) raiz.setAttribute(k, v);
    // Só o tema que vale (escolhido ou salvo) fica guardado para a próxima abertura; a prévia não.
    if (guardar) try {
      localStorage.setItem(CHAVE_ARMAZEM, JSON.stringify({ id: tema.id, variaveis: variaveisDoTema(tema), atributos: atributosDoTema(tema) }));
    } catch { /* navegador sem armazenamento: vale só nesta aba */ }
  }
  ouvintes.forEach((f) => f(tema, { previa: !guardar }));
}

/** Troca para um tema conhecido, sem recarregar. Devolve false se o id não é conhecido. */
export function trocarTema(id: string, o: { guardar?: boolean } = {}): boolean {
  const tema = conhecidos.get(id);
  if (!tema) return false;
  aplicarTema(tema, o);
  return true;
}

/** O id do último tema aplicado neste navegador, se houver. */
export function ultimoTemaGuardado(): string | null {
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE_ARMAZEM) ?? "null");
    return typeof g?.id === "string" ? g.id : null;
  } catch { return null; }
}

/**
 * Na abertura: reaplica o último tema guardado, se ele for conhecido; senão, o tema inicial.
 * Quem tiver temas do usuário registra antes de chamar (registrarTemas).
 */
export function iniciarTema(inicial: string) {
  const guardado = ultimoTemaGuardado();
  if (!(guardado && trocarTema(guardado)) && !trocarTema(inicial)) {
    const primeiro = temasConhecidos()[0];
    if (primeiro) aplicarTema(primeiro);
  }
}
