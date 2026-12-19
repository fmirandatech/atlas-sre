import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { escritaPermitida } from "../src/dashboard/origem.ts";
import { pastaDeSegredos } from "./fixtures/segredos.ts";
const SEG = pastaDeSegredos("decl");

const RAIZ = join(import.meta.dirname, "..");
const DECL = join(import.meta.dirname, "fixtures", "pacote-declarativo");
const tmp = mkdtempSync(join(tmpdir(), "rev2a-"));
const reg = join(tmp, "pacotes.yaml");
writeFileSync(reg, `pacotes:\n  - { id: decl, nome: Decl, pasta: ${DECL}, banco: atlas_decl, porta_core: 9401, porta_web: 9402 }\n`);
const env = { ...process.env, ATLAS_PACOTES: "", ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: SEG, ATLAS_PACOTE: "decl", ATLAS_CONFIG: "" };

test("cada instância tem o seu atlas.config (o portão automático não é comum)", () => {
  const s = execFileSync(process.execPath, ["--input-type=module", "-e", `const m = await import("./src/core/configuracao.ts"); console.log(m.CAMINHO_CONFIG); process.exit(0);`], { cwd: RAIZ, env, encoding: "utf8" }).trim();
  assert.equal(s, join(homedir(), ".config", "atlas", "atlas.config-decl.yaml"));
});

test("o executor também é por instância", () => {
  const destino = join(tmp, "units");
  execFileSync(process.execPath, ["src/instalar.ts", "--sem-build", "--sem-banco", "--destino", destino], { cwd: RAIZ, env, encoding: "utf8" });
  const nomes = readdirSync(destino);
  assert.ok(nomes.includes("atlas-executor@.service") && nomes.includes("atlas-executor@.timer"), nomes.join(","));
  assert.ok(!nomes.includes("atlas-executor.service"));
  assert.match(readFileSync(join(destino, "atlas-executor@.service"), "utf8"), /Environment=ATLAS_PACOTE=%i/);
  const timer = readFileSync(join(destino, "atlas-executor@.timer"), "utf8");
  assert.match(timer, /^Unit=atlas-executor@%i\.service$/m);
  assert.doesNotMatch(timer, /^Unit=atlas-executor\.service$/m);
});

test("a Ponte só aceita escrita vinda dela mesma", () => {
  const proprias = new Set(["http://localhost:8788", "http://127.0.0.1:8788"]);
  assert.ok(escritaPermitida("GET", "", proprias));
  assert.ok(escritaPermitida("POST", "http://localhost:8788", proprias));
  assert.equal(escritaPermitida("POST", "http://localhost:8798", proprias), false);
  assert.equal(escritaPermitida("POST", "", proprias), false);
  assert.equal(escritaPermitida("DELETE", "https://exemplo.com", proprias), false);
});

// ---- 2D: Host e anexos por pacote ----
import { hostPermitido } from "../src/dashboard/origem.ts";
import { pastaDosAnexos } from "../src/core/anexos.ts";

test("hostPermitido: só 127.0.0.1 e localhost na porta da instância (contra DNS rebinding)", () => {
  assert.equal(hostPermitido("127.0.0.1:8788", [8788]), true);
  assert.equal(hostPermitido("localhost:8788", [8788]), true);
  assert.equal(hostPermitido("evil.com:8788", [8788]), false);
  assert.equal(hostPermitido("127.0.0.1:8799", [8788]), false);
  assert.equal(hostPermitido(undefined, [8788]), false);
  assert.equal(hostPermitido("127.0.0.1", [8788]), false);
});

test("anexos: em instância, uma pasta por pacote", () => {
  assert.equal(pastaDosAnexos("/raiz", { id: "cliente-a" }), "/raiz/state/cliente-a/anexos");
  assert.equal(pastaDosAnexos("/raiz", null), "/raiz/state/anexos");
});
