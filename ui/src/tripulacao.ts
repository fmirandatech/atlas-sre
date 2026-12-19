/**
 * Tripulação na Ponte: avatar gerado (brasão geométrico original, a partir do nome e da cor), menção
 * @agente no pedido e o rótulo do estado. Puras (a paleta dos brasões vem do tema aplicado).
 */
import { paletaDosAgentes } from "./tema.ts";

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function iniciais(nome: string): string {
  const partes = String(nome).split(/[\s_-]+/).filter((p) => /[\p{L}\p{N}]/u.test(p));
  const fortes = partes.filter((p) => p.length > 2 || /^[A-Z0-9]+$/.test(p));
  const usar = (fortes.length ? fortes : partes).slice(0, 2);
  return usar.map((p) => [...p.replace(/[^\p{L}\p{N}]/gu, "")][0] ?? "").join("").toUpperCase() || "?";
}

const FORMAS = [
  "M50 4 L92 28 L92 72 L50 96 L8 72 L8 28 Z",          // hexágono
  "M50 4 L96 50 L50 96 L4 50 Z",                        // losango
  "M50 4 L90 18 L90 52 Q90 82 50 96 Q10 82 10 52 L10 18 Z", // escudo
  "M50 6 A44 44 0 1 1 49.9 6 Z",                        // círculo
];

/** Avatar padrão do agente: SVG em data URI. Só formas e texto; nada executável. */
export function brasao(nome: string, cor: string | null | undefined, paleta: string[] = paletaDosAgentes()): string {
  const h = hash(String(nome));
  const c = cor && /^#[0-9a-fA-F]{6}$/.test(cor) ? cor : paleta.length ? paleta[h % paleta.length] : "currentColor";
  const forma = FORMAS[(h >>> 3) % FORMAS.length];
  const raio = 18 + ((h >>> 7) % 3) * 6;
  const ini = iniciais(nome).replace(/[<>&"']/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${forma}" fill="${c}" fill-opacity="0.18" stroke="${c}" stroke-width="4"/><circle cx="50" cy="50" r="${raio}" fill="none" stroke="${c}" stroke-opacity="0.45" stroke-width="2"/><text x="50" y="60" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="${ini.length > 1 ? 30 : 36}" fill="${c}">${ini}</text></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

/** "@revisor olha o MR" no começo do pedido escolhe o agente "revisor". */
export function mencao(texto: string, ids: string[]): { agente: string; texto: string } | null {
  const m = /^\s*@([a-z][a-z0-9-]{1,39})\b\s*([\s\S]*)$/.exec(texto);
  return m && ids.includes(m[1]) ? { agente: m[1], texto: m[2].trim() } : null;
}

export function rotuloEstado(e: { estado: string; missao?: number }): string {
  if (e.estado === "trabalhando") return `trabalhando na missão ${e.missao}`;
  if (e.estado === "esperando") return `esperando você (missão ${e.missao})`;
  return "livre";
}
