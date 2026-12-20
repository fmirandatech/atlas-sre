/**
 * Do caminho pedido ao destino: /<id>/core/x vai ao atlas-core do pacote (como /x); /<id>/x vai ao
 * atlas-web (como /x); /entrada/... fica na própria entrada. Pura.
 * Nada é decodificado aqui: caminho com ponto, barra, contrabarra ou NUL codificados, "..", "//" ou
 * contrabarra é recusado, e o id do pacote tem de casar com o regex do registro já como veio.
 * Pacote inexistente e pacote fora da conta dão o mesmo null (o chamador responde 404 igual).
 */
import type { PacoteDoRegistro } from "../registro.ts";
import type { Conta } from "./contas.ts";

export type Destino =
  | { tipo: "web" | "core"; pacote: PacoteDoRegistro; caminho: string }
  | { tipo: "entrada"; caminho: string }
  | { tipo: "redirecionar"; caminho: string };

const RE_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const RESERVADOS = new Set(["entrada", "login", "sair", "api", "static", "assets"]);

export function caminhoHostil(bruto: string): boolean {
  const so = bruto.split("?")[0];
  return !so.startsWith("/") || so.includes("\\") || so.includes("\0") || so.includes("//")
    || /%(2e|2f|5c|00)/i.test(so) || so.split("/").some((s) => s === ".." || s === ".");
}

export const podeVer = (conta: Conta, id: string) => conta.papel === "admin" || conta.pacotes.includes(id);

export function rotear(bruto: string, conta: Conta, regs: PacoteDoRegistro[]): Destino | null {
  if (caminhoHostil(bruto)) return null;
  const i = bruto.indexOf("?");
  const so = i < 0 ? bruto : bruto.slice(0, i), busca = i < 0 ? "" : bruto.slice(i);
  if (so === "/entrada" || so.startsWith("/entrada/")) return { tipo: "entrada", caminho: bruto };
  const m = /^\/([^/]+)(\/.*)?$/.exec(so);
  if (!m) return null;
  const [, id, resto] = m;
  if (!RE_ID.test(id) || RESERVADOS.has(id)) return null;
  const pacote = regs.find((r) => r.id === id);
  if (!pacote || !podeVer(conta, id)) return null;
  if (resto === undefined) return { tipo: "redirecionar", caminho: `/${id}/${busca}` };
  if (/^\/core\/interno(\/|$)/.test(resto)) return null;   // conversa só entre a entrada e os pacotes (src/core/pedidos-rotas.ts)
  if (resto === "/core" || resto.startsWith("/core/")) return { tipo: "core", pacote, caminho: (resto.slice(5) || "/") + busca };
  return { tipo: "web", pacote, caminho: resto + busca };
}

/** Rotas do core que só o administrador usa: registrar e ativar pacote, e toda escrita em /config. Pura. */
export function soAdmin(metodo: string, caminhoCore: string): boolean {
  const so = caminhoCore.split("?")[0];
  if (/^\/config\/pacotes(\/|$)/.test(so)) return true;
  return metodo.toUpperCase() !== "GET" && metodo.toUpperCase() !== "HEAD" && /^\/config(\/|$)/.test(so);
}
