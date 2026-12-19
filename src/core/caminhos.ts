/**
 * Sugestões para o @ da conversa: os caminhos que começam com o que a pessoa digitou.
 * - modo "pacote": a pasta do pacote, com arquivos e pastas, em caminho relativo;
 * - modo "casa" (pacote Atlas): a pasta pessoal, só pastas, sem ocultas nem sensíveis, em "~/...".
 * Nunca sai da base: "..", absoluto de fora e link simbólico para fora devolvem a lista vazia. Só lê nomes.
 */
import { readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export interface Sugestao { caminho: string; pasta: boolean }
const PULAR = new Set(["node_modules", ".git"]);
const LIMITE = 30;

const dentro = (base: string, p: string) => p === base || p.startsWith(base + sep);

/** Nome de pasta que costuma guardar credencial ou segredo: no modo casa (o HOME), fica de fora das sugestões. Pura. */
export function nomeSensivel(nome: string): boolean {
  return /credencia|credential|secret|segredo|senha|password|passwd|token|chave|^keys?$|private|privad|vault|cofre|^certs?$|certificad|wallet|carteira|gnupg|^\.?ssh$/i.test(nome);
}

export function sugerirCaminhos(o: { base: string; q: string; modo: "pacote" | "casa"; bloqueadas?: string[] }): Sugestao[] {
  let base: string;
  try { base = realpathSync(o.base); } catch { return []; }
  let q = String(o.q ?? "");
  // No modo casa, "~" e o absoluto dentro do HOME viram relativos a ele.
  if (o.modo === "casa") {
    if (q === "~") q = "";
    else if (q.startsWith("~/")) q = q.slice(2);
    else if (q.startsWith("/")) { if (!dentro(o.base, q.replace(/\/+$/, "")) && !q.startsWith(o.base + "/")) return []; q = q.slice(o.base.length).replace(/^\/+/, ""); }
  } else if (q.startsWith("/")) {
    if (!q.startsWith(o.base + "/") && !q.startsWith(base + "/")) return [];
    q = q.slice((q.startsWith(base + "/") ? base : o.base).length + 1);
  }
  if (q.split("/").some((s) => s === "..")) return [];
  const corte = q.lastIndexOf("/");
  const dirRel = corte >= 0 ? q.slice(0, corte) : "";
  const prefixo = (corte >= 0 ? q.slice(corte + 1) : q).toLowerCase();
  if (o.modo === "casa" && (prefixo.startsWith(".") || dirRel.split("/").some((s) => s.startsWith(".")))) return [];

  let dir: string;
  try { dir = realpathSync(join(base, dirRel)); } catch { return []; }
  if (!dentro(base, dir)) return [];
  if (o.modo === "casa" && dir !== base) { const partes = relative(base, dir).split(sep); if (partes.some((x) => x.startsWith(".") || nomeSensivel(x)) || (o.bloqueadas ?? []).includes(partes[0])) return []; }
  let nomes: string[];
  try { nomes = readdirSync(dir); } catch { return []; }

  const bloqueadas = new Set(o.bloqueadas ?? []);
  const out: Sugestao[] = [];
  for (const nome of nomes) {
    if (PULAR.has(nome) || !nome.toLowerCase().startsWith(prefixo)) continue;
    if (nome.startsWith(".") && (o.modo === "casa" || !prefixo.startsWith("."))) continue;
    if (o.modo === "casa" && !dirRel && bloqueadas.has(nome)) continue;
    const completo = join(dir, nome);
    let real: string, pasta: boolean;
    try { real = realpathSync(completo); pasta = statSync(real).isDirectory(); } catch { continue; }
    if (!dentro(base, real)) continue;
    // No modo casa, o filtro de ocultas e sensíveis vale para o destino real (um atalho para ~/.ssh não passa).
    if (o.modo === "casa") { const partes = relative(base, real).split(sep); if (partes.some((x) => x.startsWith(".") || nomeSensivel(x)) || bloqueadas.has(partes[0])) continue; }
    if (o.modo === "casa" && !pasta) continue;
    const rel = relative(base, completo).split(sep).join("/") + (pasta ? "/" : "");
    out.push({ caminho: o.modo === "casa" ? `~/${rel}` : rel, pasta });
  }
  const cmp = (a: Sugestao, b: Sugestao) => (a.pasta === b.pasta ? a.caminho.localeCompare(b.caminho, "pt-BR", { sensitivity: "base" }) : a.pasta ? -1 : 1);
  return out.sort(cmp).slice(0, LIMITE);
}
