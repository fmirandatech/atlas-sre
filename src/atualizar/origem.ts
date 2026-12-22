/** Where Atlas comes from. The signature is what decides; this only says where to look. */
export const REPOSITORIO = "fmirandatech/atlas-sre";
export const PAGINA = `https://github.com/${REPOSITORIO}`;
export const GIT = `${PAGINA}.git`;
export const API_DE_VERSOES = `https://api.github.com/repos/${REPOSITORIO}/releases?per_page=30`;

/** A small file attached to a release. */
export async function baixarAnexo(nome: string, versao: string): Promise<Buffer> {
  const r = await fetch(`${PAGINA}/releases/download/v${versao}/${nome}`, { headers: { "user-agent": "atlas-sre" }, signal: AbortSignal.timeout(30_000) })
    .catch(() => { throw new Error("não consegui falar com o GitHub; confira a internet desta máquina"); });
  if (!r.ok) throw new Error(r.status === 404 ? "ela ainda não foi assinada" : `o GitHub respondeu com o erro ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > 10_000) throw new Error("o arquivo é maior do que deveria");
  return b;
}
