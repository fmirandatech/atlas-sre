/** The one-line install script served by the website (site/public/install.sh). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(RAIZ, "site/public/install.sh");
const sh = readFileSync(SCRIPT, "utf8");

test("install.sh: valid bash, and nothing runs until the whole file has arrived", () => {
  assert.equal(spawnSync("bash", ["-n", SCRIPT]).status, 0);
  const linhas = sh.trimEnd().split("\n");
  assert.equal(linhas.at(-1), 'main "$@"');
  assert.match(sh, /^set -euo pipefail$/m);
});

test("install.sh: clones the official repository and runs the repository installer", () => {
  assert.match(sh, /https:\/\/github\.com\/fmirandatech\/atlas-sre\.git/);
  assert.match(sh, /exec \.\/instalar\.sh "\$@"/);
});

test("install.sh: refuses a folder that exists and is not Atlas, without touching it", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-uma-linha-"));
  const alvo = join(dir, "ocupado");
  writeFileSync(alvo, "não é o Atlas");
  const r = spawnSync("bash", [SCRIPT], { env: { ...process.env, ATLAS_DIR: alvo }, encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /already exists and is not an Atlas SRE checkout/);
  assert.equal(readFileSync(alvo, "utf8"), "não é o Atlas");
});
