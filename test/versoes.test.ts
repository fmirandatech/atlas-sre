/** Which published version is worth announcing: pure rules, no network and no database. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { canalPadrao, compararVersoes, lerReleases, novaVersao, resumoEmPortugues, type Release } from "../src/entrada/versoes.ts";

const r = (versao: string, o: Partial<Release> = {}): Release => ({ versao, publicada_em: "2027-01-10T00:00:00Z", texto: "", ...o });

test("versions follow the SemVer order, prereleases included", () => {
  const ordem = ["0.1.0-beta.1", "0.1.0-beta.2", "0.1.0-beta.10", "0.1.0-rc.1", "0.1.0", "0.1.1", "0.2.0-beta.1", "0.2.0", "0.10.0", "1.0.0"];
  for (let i = 0; i < ordem.length; i++) for (let j = 0; j < ordem.length; j++)
    assert.equal(Math.sign(compararVersoes(ordem[i], ordem[j])), Math.sign(i - j), `${ordem[i]} x ${ordem[j]}`);
  assert.ok(compararVersoes("1.0.0-beta", "1.0.0-beta.1") < 0);
  assert.ok(compararVersoes("1.0.0-1", "1.0.0-beta") < 0);
});

test("the channel follows what is installed: a beta stays on beta, a final version on stable", () => {
  assert.equal(canalPadrao("0.1.0-beta.1"), "beta");
  assert.equal(canalPadrao("0.1.0"), "estavel");
});

test("the newest version above the installed one; stable never offers a prerelease", () => {
  const lista = [r("0.1.0-beta.2"), r("0.2.0-beta.1"), r("0.1.0"), r("0.1.0-beta.1")];
  assert.equal(novaVersao(lista, "0.1.0-beta.1", "beta")?.versao, "0.2.0-beta.1");
  assert.equal(novaVersao(lista, "0.1.0-beta.1", "estavel")?.versao, "0.1.0");
  assert.equal(novaVersao(lista, "0.1.0", "estavel"), null);
  assert.equal(novaVersao(lista, "0.2.0-beta.1", "beta"), null);
  assert.equal(novaVersao([], "0.1.0", "beta"), null);
});

test("an installed version that cannot be read announces nothing", () => {
  assert.equal(novaVersao([r("9.0.0")], "desenvolvimento", "beta"), null);
});

test("GitHub's answer: drafts and tags that are not a version are left out, and only the needed fields stay", () => {
  const lista = lerReleases([
    { tag_name: "v0.2.0", draft: false, prerelease: false, published_at: "2027-01-10T00:00:00Z", body: "x", html_url: "https://exemplo.invalid/" },
    { tag_name: "v0.3.0", draft: true, published_at: null, body: "" },
    { tag_name: "nightly", draft: false, published_at: "2027-01-10T00:00:00Z", body: "" },
    { tag_name: "v0.4.0; rm -rf /", draft: false, published_at: "2027-01-10T00:00:00Z", body: "" },
    null, "x",
  ]);
  assert.deepEqual(lista, [{ versao: "0.2.0", publicada_em: "2027-01-10T00:00:00Z", texto: "x" }]);
  assert.deepEqual(lerReleases({ message: "rate limit" }), []);
});

test("a release counts as signed only with both files", () => {
  const de = (...nomes: string[]) => lerReleases([{ tag_name: "v0.2.0", draft: false, published_at: null, body: "", assets: nomes.map((name) => ({ name })) }])[0].assinada;
  assert.equal(de("atlas-sre-v0.2.0.txt", "atlas-sre-v0.2.0.txt.sig"), true);
  assert.equal(de("atlas-sre-v0.2.0.txt"), undefined);
  assert.equal(de("atlas-sre-v0.1.0.txt", "atlas-sre-v0.1.0.txt.sig"), undefined);
});

test("a version GitHub marks as prerelease counts as one even without a suffix", () => {
  const lista = lerReleases([{ tag_name: "v0.5.0", draft: false, prerelease: true, published_at: null, body: null }]);
  assert.equal(novaVersao(lista, "0.1.0", "estavel"), null);
  assert.equal(novaVersao(lista, "0.1.0", "beta")?.versao, "0.5.0");
});

test("the summary is the Portuguese part when there is one, without the version heading", () => {
  const texto = "## 0.1.0 (2027-01-10)\n\nHello\n\n### English\n\nenglish\n\n### Português\n\n**O que muda**\n\n- um\n\n### Fixed\n\n* x";
  assert.equal(resumoEmPortugues(texto), "**O que muda**\n\n- um");
  assert.equal(resumoEmPortugues("## [0.2.0](https://exemplo.invalid) (2027-01-10)\n\n### New\n\n* a\r\n"), "### New\n\n* a");
  assert.equal(resumoEmPortugues(""), "");
  assert.ok(resumoEmPortugues("a".repeat(50_000)).length <= 6_001);
});
