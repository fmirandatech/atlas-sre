/**
 * Which published version is worth announcing. Pure rules: no network, no database, no clock.
 * A version is SemVer without the "v"; the tag on GitHub has it.
 */
export type Canal = "estavel" | "beta";
export interface Release { versao: string; publicada_em: string | null; texto: string; /** GitHub marks it as a prerelease, and the version has no suffix saying so. */ previa?: true; /** The signature files are attached: the updater can install it. */ assinada?: true }

const RE_VERSAO = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const TEXTO_MAXIMO = 20_000, RESUMO_MAXIMO = 6_000;

function partes(v: string): { n: number[]; pre: string[] } | null {
  const m = v.length <= 80 ? RE_VERSAO.exec(v) : null;
  return m ? { n: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split(".") : [] } : null;
}

/** SemVer precedence: negative when a comes before b. Both must be valid versions. */
export function compararVersoes(a: string, b: string): number {
  const x = partes(a), y = partes(b);
  if (!x || !y) throw new Error(`not a version: ${x ? b : a}`);
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] - y.n[i];
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;   // a final version comes after its prereleases
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i], pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (p === q) continue;
    if (pn && qn) return Number(p) - Number(q);
    if (pn !== qn) return pn ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return x.pre.length - y.pre.length;
}

/** Who runs a beta hears about betas; who runs a final version, only about final ones. */
export const canalPadrao = (atual: string): Canal => (partes(atual)?.pre.length ? "beta" : "estavel");

/** The newest version of the channel above the installed one, or null. */
export function novaVersao(releases: Release[], atual: string, canal: Canal): Release | null {
  if (!partes(atual)) return null;
  return releases
    .filter((r) => partes(r.versao) && (canal === "beta" || (!r.previa && !partes(r.versao)!.pre.length)) && compararVersoes(r.versao, atual) > 0)
    .sort((a, b) => compararVersoes(b.versao, a.versao))[0] ?? null;
}

/** GitHub's list of releases, keeping only what Atlas uses. Anything unexpected is left out. */
export function lerReleases(corpo: unknown): Release[] {
  if (!Array.isArray(corpo)) return [];
  return corpo.flatMap((r): Release[] => {
    const versao = typeof r?.tag_name === "string" && r.tag_name.startsWith("v") ? r.tag_name.slice(1) : "";
    const p = partes(versao);
    if (!p || r.draft !== false) return [];
    return [{
      versao, publicada_em: typeof r.published_at === "string" && !Number.isNaN(Date.parse(r.published_at)) ? r.published_at : null,
      texto: typeof r.body === "string" ? r.body.slice(0, TEXTO_MAXIMO) : "",
      ...(r.prerelease === true && !p.pre.length ? { previa: true as const } : {}),
      ...([".txt", ".txt.sig"].every((f) => Array.isArray(r.assets) && r.assets.some((a: any) => a?.name === `atlas-sre-v${versao}${f}` && a?.state !== "starter")) ? { assinada: true as const } : {}),
    }];
  });
}

/** What changed, for the screen: the "### Português" part when the text has one, without the version heading. */
export function resumoEmPortugues(texto: string): string {
  const linhas = texto.replace(/\r\n?/g, "\n").split("\n");
  const inicio = linhas.findIndex((l) => /^### Português\s*$/.test(l));
  let parte: string[];
  if (inicio >= 0) {
    const fim = linhas.findIndex((l, i) => i > inicio && /^#{1,3} /.test(l));
    parte = linhas.slice(inicio + 1, fim < 0 ? undefined : fim);
  } else parte = linhas.filter((l, i) => !(/^## /.test(l) && linhas.slice(0, i).every((x) => !x.trim())));
  const t = parte.join("\n").trim();
  return t.length > RESUMO_MAXIMO ? `${t.slice(0, RESUMO_MAXIMO)}…` : t;
}
