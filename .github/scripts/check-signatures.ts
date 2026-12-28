/**
 * Opens an issue when the newest release has no signature: until it is signed, nobody can install it
 * from the screen. It only looks at the names of the attached files; the key never comes near the CI.
 */
import { lerReleases, novaVersao, type Release } from "../../src/entrada/versoes.ts";

const HOUR = 3_600_000;
/** Time for the maintainer to sign after publishing. */
const GRACE = 2 * HOUR;

/** The versions Atlas offers now, one per channel, that were published a while ago and are not signed. Older ones no longer matter. */
export function unsignedVersions(releases: Release[], now: number): string[] {
  const offered = (["estavel", "beta"] as const).map((channel) => novaVersao(releases, "0.0.0-0", channel));
  const late = offered.filter((r) => r && !r.assinada && !(r.publicada_em && now - Date.parse(r.publicada_em) < GRACE));
  return [...new Set(late.map((r) => r!.versao))];
}

export const issueTitle = (version: string) => `Release v${version} is not signed`;

export const issueBody = (version: string) => `v${version} was published without the maintainer's signature, so Atlas does not show the install button for it.

On the maintainer's machine, from the repository folder:

\`\`\`bash
.github/scripts/sign-release.sh v${version} ~/.ssh/atlas-release
\`\`\`

See [Signing](https://github.com/fmirandatech/atlas-sre/blob/main/RELEASING.md#signing). Close this issue once the release is signed. It is opened only once per version.
`;

async function main() {
  const { GH_TOKEN, REPO } = process.env;
  if (!GH_TOKEN || !REPO) throw new Error("GH_TOKEN and REPO are required");
  const api = async (path: string, body?: object): Promise<any> => {
    const r = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${path}`);
    return r.json();
  };

  const versions = unsignedVersions(lerReleases(await api("releases?per_page=100")), Date.now());
  if (!versions.length) return console.log("The newest releases are signed, or were published just now.");
  // Only issues this workflow opened count: anyone can open one with the same title.
  const mine: any[] = await api("issues?state=all&creator=github-actions%5Bbot%5D&per_page=100");
  for (const version of versions) {
    const title = issueTitle(version);
    const existing = mine.find((i) => i.title === title);
    if (existing) { console.log(`${title}: already reported in #${existing.number}`); continue; }
    const issue = await api("issues", { title, body: issueBody(version) });
    console.log(`${title}: opened #${issue.number}`);
  }
}

if (import.meta.main) await main();
