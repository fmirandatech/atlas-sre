/** What the updater accepts: the request, the signed text of a release and what a version requires. Pure. */
import { compararVersoes } from "../entrada/versoes.ts";

export interface Pedido { para: string; quando: "agora" | "sem-missoes"; quem: string }
export interface Manifesto { versao: string; commit: string; hash: string }

const RE_VERSAO = /^\d+\.\d+\.\d+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

export function lerPedido(v: any): Pedido {
  if (typeof v?.para !== "string" || v.para.length > 80 || !RE_VERSAO.test(v.para)) throw new Error("pedido de atualização sem uma versão válida");
  if (v.quando !== "agora" && v.quando !== "sem-missoes") throw new Error("pedido de atualização sem dizer quando");
  if (typeof v.quem !== "string" || !v.quem.trim() || v.quem.length > 80) throw new Error("pedido de atualização sem dizer quem pediu");
  return { para: v.para, quando: v.quando, quem: v.quem };
}

/** The text that .github/scripts/sign-release.sh signs. */
export function lerManifesto(texto: string): Manifesto {
  const m = /^version: v(\S+)\ncommit: ([0-9a-f]{40})\nsha256 of git archive \(tar\): ([0-9a-f]{64})\n$/.exec(texto);
  if (!m || !RE_VERSAO.test(m[1])) throw new Error("o arquivo assinado da versão não está no formato esperado");
  return { versao: m[1], commit: m[2], hash: m[3] };
}

/** Versions that need ./instalar.sh (package.json, atlas.pelo_terminal): is there one between the two? */
export function precisaDoTerminal(lista: unknown, de: string, para: string): boolean {
  return Array.isArray(lista) && lista.some((v) => typeof v === "string" && RE_VERSAO.test(v) && compararVersoes(v, de) > 0 && compararVersoes(v, para) <= 0);
}

/** Does this Node satisfy "engines": ">=N" or ">=N.N"? Anything else counts as no. */
export function nodeServe(exigido: unknown, atual: string): boolean {
  if (exigido === undefined) return true;
  const m = /^>=\s*(\d+)(?:\.(\d+))?(?:\.\d+)?$/.exec(String(exigido)), [a, b] = atual.split(".").map(Number);
  return !!m && (a > Number(m[1]) || (a === Number(m[1]) && b >= Number(m[2] ?? 0)));
}
