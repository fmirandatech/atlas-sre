/**
 * Base do caminho da Ponte. Atrás da entrada única, a Ponte de um pacote vive em /<id>/ e o
 * atlas-web escreve <meta name="atlas-base" content="/<id>">: tudo passa a ser relativo a ela, e o
 * core fica em /<id>/core. Sem a meta (acesso direto pela porta), vale o jeito antigo. Puras.
 */
export function baseDaMeta(v: string | null | undefined): string {
  return typeof v === "string" && /^\/[a-z0-9][a-z0-9-]{0,40}$/.test(v) ? v : "";
}
export const rotaComBase = (base: string, rota: string) => `${base}${rota}`;
export function coreDe(base: string, loc: { protocol: string; hostname: string }, porta: string): string {
  return base ? `${base}/core` : `${loc.protocol}//${loc.hostname}:${porta}`;
}
