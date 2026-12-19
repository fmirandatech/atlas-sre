/**
 * A Ponte (atlas-web) só aceita escrita (POST, PUT, DELETE...) vinda da própria Ponte.
 * Sem isso, a Ponte de outro pacote, ou qualquer página aberta no navegador, gravaria aqui.
 */
export function escritaPermitida(metodo: string, origem: string, proprias: Set<string>): boolean {
  const m = metodo.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return true;
  return proprias.has(origem);
}

/**
 * Host aceito: só 127.0.0.1 ou localhost na porta da instância. Um site que faça o próprio nome
 * resolver para 127.0.0.1 (DNS rebinding) chega com outro Host e é recusado.
 */
export function hostPermitido(host: string | undefined, portas: number[]): boolean {
  const m = /^(127\.0\.0\.1|localhost):(\d+)$/.exec(String(host ?? ""));
  return !!m && portas.includes(Number(m[2]));
}

// ---- Atrás da entrada única (plano 4A) -------------------------------------------------------
import { confere } from "../entrada/segredo.ts";
type Cabecalhos = Record<string, string | string[] | undefined>;

/** A chamada traz o segredo do pacote (X-Atlas-Entrada): veio da entrada. */
export function chamadaDaEntrada(h: Cabecalhos, segredo: string | null): boolean {
  return confere(h["x-atlas-entrada"] as string | undefined, segredo);
}

/**
 * O que fazer com um pedido quando o pacote pode estar atrás da entrada. Pura.
 * Modo desligado: tudo passa, como antes. Ligado: com o segredo passa; sem ele, navegação de página
 * (GET que aceita HTML) vai para a entrada, e o resto é recusado. Ligado sem o arquivo do segredo: recusa tudo.
 */
export function guardaDaEntrada(metodo: string, h: Cabecalhos, o: { atras: boolean; segredo: string | null; entradaOrigem: string; id: string }): "ok" | "recusar" | { redirecionar: string } {
  if (!o.atras) return "ok";
  if (chamadaDaEntrada(h, o.segredo)) return "ok";
  if (o.segredo && metodo.toUpperCase() === "GET" && String(h.accept ?? "").includes("text/html")) return { redirecionar: `${o.entradaOrigem}/${o.id}/` };
  return "recusar";
}

/** Origens que podem escrever: a própria porta e, se houver, a origem pública da entrada. */
export function origensProprias(porta: number, entradaOrigem?: string | string[]): Set<string> {
  const s = new Set([`http://127.0.0.1:${porta}`, `http://localhost:${porta}`]);
  for (const o of Array.isArray(entradaOrigem) ? entradaOrigem : entradaOrigem ? [entradaOrigem] : []) s.add(o);
  return s;
}

/** Põe <meta name="atlas-base"> no index.html da Ponte, para ela montar as rotas pelo caminho do pacote. */
export function injetarBase(html: string, base: string | string[] | undefined): string {
  if (typeof base !== "string" || !/^\/[a-z0-9][a-z0-9-]{0,40}$/.test(base)) return html;
  return html.replace("<head>", `<head><meta name="atlas-base" content="${base}">`);
}

/**
 * A conta que a entrada informou, numa meta do index.html: o tema guardado no navegador só é
 * reaplicado antes do primeiro desenho se for da mesma conta (contas na mesma origem não herdam
 * o tema umas das outras). Só o nome, já validado por contaDaEntrada. Pura.
 */
export function injetarConta(html: string, conta: string | null): string {
  if (!conta || !/^[a-z][a-z0-9._-]{1,39}$/.test(conta)) return html;
  return html.replace("<head>", `<head><meta name="atlas-conta" content="${conta}">`);
}

/** A conta que a entrada informou, só quando a chamada traz o segredo e o nome é válido. */
export function contaDaEntrada(h: Cabecalhos, segredo: string | null): string | null {
  const c = h["x-atlas-conta"];
  return chamadaDaEntrada(h, segredo) && typeof c === "string" && /^[a-z][a-z0-9._-]{1,39}$/.test(c) ? c : null;
}

/** A lista de pacotes que a Ponte de um pacote mostra: atrás da entrada, só ele mesmo (a lista da conta vem da entrada). Pura. */
export function pacotesVisiveis<T extends { id: string }>(regs: T[], atual: string | null, atras: boolean): T[] {
  return atras ? regs.filter((r) => r.id === atual) : regs;
}

/**
 * Pela entrada, a Ponte e o core estão na mesma origem, e o navegador não manda Origin num GET (nem no
 * EventSource) de mesma origem. Com o segredo da entrada e sem Origin, o core não exige o CORS: quem
 * chegou passou pelo login, e a escrita (que sempre leva Origin) continua conferida pela entrada e pelo core.
 */
export function dispensaCors(h: Cabecalhos, segredo: string | null, atras: boolean): boolean {
  return atras && !h.origin && chamadaDaEntrada(h, segredo);
}
