/** The one-line install script served by the website (site/public/install.sh). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

// A checkout whose origin is the official repository gets past the folder check
// and reaches "git pull"; a stub git stops it right there, so nothing is installed.
function tentaAtualizar(origin: string) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-uma-linha-"));
  const alvo = join(dir, "atlas-sre");
  mkdirSync(join(alvo, ".git"), { recursive: true });
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "git"),
    `#!/usr/bin/env bash\ncase "$*" in\n  *"remote get-url origin"*) echo '${origin}' ;;\n  *"rev-parse"*) echo main ;;\n  *pull*) echo PULL-CALLED >&2; exit 42 ;;\nesac\n`,
    { mode: 0o755 },
  );
  return spawnSync("bash", [SCRIPT], { env: { ...process.env, ATLAS_DIR: alvo, PATH: `${bin}:${process.env.PATH}` }, encoding: "utf8" });
}

for (const origin of [
  "https://github.com/fmirandatech/atlas-sre.git",
  "https://github.com/fmirandatech/atlas-sre",
  "git@github.com:fmirandatech/atlas-sre.git",
  "git@github.com:fmirandatech/atlas-sre",
  "ssh://git@github.com/fmirandatech/atlas-sre.git",
  "ssh://git@github.com/fmirandatech/atlas-sre",
]) {
  test(`install.sh: accepts an existing checkout with origin ${origin}`, () => {
    const r = tentaAtualizar(origin);
    assert.match(r.stderr, /PULL-CALLED/);
    assert.match(r.stdout, /Updating Atlas SRE in .* \(branch main\)/);
  });
}

test("install.sh: refuses a checkout of another repository", () => {
  const r = tentaAtualizar("git@github.com:someone/other-project.git");
  assert.doesNotMatch(r.stderr, /PULL-CALLED/);
  assert.match(r.stderr, /is a git repository, but not Atlas SRE/);
});
