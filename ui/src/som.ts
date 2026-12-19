/**
 * Bipes do computador de bordo, sintetizados na hora (Web Audio, sem arquivos de som).
 *   navegar -> dois tons subindo, curto (troca de estação)
 *   aba     -> um tom só, bem curto (aba, seleção)
 *   janela  -> três tons rápidos (janela que abre por cima)
 * Liga/desliga pelo botão na barra de cima; a escolha fica no navegador (localStorage) e vence.
 * Sem escolha guardada, vale o "som.de-inicio" do tema aplicado (definirSomDoTema).
 */
export type Bipe = "navegar" | "aba" | "janela" | "concluida" | "atencao" | "fala";

const CHAVE = "atlas.som";
let ctx: AudioContext | null = null;
const ouvintes = new Set<(ligado: boolean) => void>();
let doTema = true;

/** A escolha guardada pela pessoa, se houver. */
function escolha(): boolean | null {
  try { const v = localStorage.getItem(CHAVE); return v === "1" ? true : v === "0" ? false : null; } catch { return null; }
}

export function somLigado(): boolean { return escolha() ?? doTema; }

/** O tema diz se o som começa ligado; só vale para quem ainda não escolheu. */
export function definirSomDoTema(ligado: boolean) {
  const antes = somLigado();
  doTema = ligado;
  if (somLigado() !== antes) ouvintes.forEach((f) => f(somLigado()));
}

export function definirSom(ligado: boolean) {
  try { localStorage.setItem(CHAVE, ligado ? "1" : "0"); } catch { /* navegador sem armazenamento: vale só nesta aba */ }
  ouvintes.forEach((f) => f(ligado));
  if (ligado) bipe("aba");
}

export function aoMudarSom(f: (ligado: boolean) => void) { ouvintes.add(f); return () => { ouvintes.delete(f); }; }

const TONS: Record<Bipe, Array<[freq: number, inicio: number, duracao: number]>> = {
  navegar: [[1318.5, 0, 0.07], [1975.5, 0.075, 0.09]],
  aba: [[1760, 0, 0.055]],
  janela: [[1174.7, 0, 0.05], [1568, 0.055, 0.05], [2349.3, 0.11, 0.08]],
  // missão concluída: acorde subindo, mais longo; precisa de você: dois tons iguais, insistentes
  concluida: [[1046.5, 0, 0.09], [1318.5, 0.1, 0.09], [1568, 0.2, 0.18]],
  atencao: [[1760, 0, 0.08], [1760, 0.16, 0.08]],
  // a "voz" do balão de diálogo: um tec curtíssimo e baixo por letra (com limite de taxa na tela)
  fala: [[880, 0, 0.018]],
};

export function bipe(tipo: Bipe) {
  if (!somLigado()) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const agora = ctx.currentTime + 0.01;
    const saida = ctx.createGain();
    saida.gain.value = tipo === "fala" ? 0.03 : 0.11;
    saida.connect(ctx.destination);
    for (const [freq, inicio, duracao] of TONS[tipo]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(freq, agora + inicio);
      // Ataque rápido e queda exponencial: o "pip" característico, sem estalo.
      g.gain.setValueAtTime(0.0001, agora + inicio);
      g.gain.exponentialRampToValueAtTime(1, agora + inicio + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, agora + inicio + duracao);
      o.connect(g).connect(saida);
      o.start(agora + inicio);
      o.stop(agora + inicio + duracao + 0.02);
    }
  } catch { /* sem Web Audio: silêncio */ }
}
