import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pastaDeSegredos } from "./fixtures/segredos.ts";
const SEG = pastaDeSegredos("decl");

const RAIZ = join(import.meta.dirname, "..");
const DECL = join(import.meta.dirname, "fixtures", "pacote-declarativo");
const tmp = mkdtempSync(join(tmpdir(), "inst-units-"));
const reg = join(tmp, "pacotes.yaml");
writeFileSync(reg, `pacotes:\n  - { id: decl, nome: Decl, pasta: ${DECL}, banco: atlas_decl, porta_core: 9301, porta_web: 9302 }\n`);
const destino = join(tmp, "units");

test("instância grava as units template e marca as do pacote com ATLAS_PACOTE", () => {
  execFileSync(process.execPath, ["src/instalar.ts", "--sem-build", "--sem-banco", "--destino", destino], {
    cwd: RAIZ, env: { ...process.env, ATLAS_PACOTES: "", ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: SEG, ATLAS_PACOTE: "decl" }, encoding: "utf8",
  });
  const nomes = readdirSync(destino);
  assert.ok(nomes.includes("atlas-core@.service") && nomes.includes("atlas-web@.service"), nomes.join(","));
  assert.ok(!nomes.includes("atlas-core.service") && !nomes.includes("atlas-web.service"), "sem as units de pacote único");
  assert.match(readFileSync(join(destino, "atlas-core@.service"), "utf8"), /Environment=ATLAS_PACOTE=%i/);
  assert.match(readFileSync(join(destino, "atlas-executor@.service"), "utf8"), /Environment=ATLAS_PACOTE=%i/);
});

test("cada pacote tem o seu arquivo de ambiente; nunca um arquivo comum a todos", () => {
  const core = readFileSync(join(destino, "atlas-core@.service"), "utf8");
  assert.match(core, /EnvironmentFile=-%h\/\.config\/atlas\/ambiente-%i\.env/);
  assert.doesNotMatch(core, /EnvironmentFile=-?%h\/\.config\/atlas\/ambiente\.env/);
  assert.match(readFileSync(join(destino, "atlas-executor@.service"), "utf8"), /EnvironmentFile=-%h\/\.config\/atlas\/ambiente-%i\.env/);
});

test("o provisionador é a única unit com a credencial de administrador do Postgres", () => {
  const prov = readFileSync(join(destino, "atlas-provisionar@.service"), "utf8");
  assert.match(prov, /EnvironmentFile=-%h\/\.config\/atlas\/secrets-admin\.env/);
  assert.doesNotMatch(prov, /ATLAS_PACOTE/);
  assert.match(prov, /src\/provisionar\.ts %i/);
  for (const n of readdirSync(destino).filter((x) => x !== "atlas-provisionar@.service")) {
    assert.doesNotMatch(readFileSync(join(destino, n), "utf8"), /secrets-admin/, n);
  }
});

test("entrada única: unit própria sem ATLAS_PACOTE; core e web leem o entrada.env", () => {
  const e = readFileSync(join(destino, "atlas-entrada.service"), "utf8");
  assert.doesNotMatch(e, /ATLAS_PACOTE/);
  assert.doesNotMatch(e, /ambiente-/, "a entrada não carrega o ambiente de nenhum pacote");
  assert.match(e, /EnvironmentFile=-%h\/\.config\/atlas\/entrada\.env/);
  assert.match(e, /src\/entrada\/main\.ts/);
  for (const n of ["atlas-core@.service", "atlas-web@.service"])
    assert.match(readFileSync(join(destino, n), "utf8"), /EnvironmentFile=-%h\/\.config\/atlas\/entrada\.env/, n);
});

test("atualização: com --sobrescrever a unit antiga é trocada e fica uma cópia; sem ele, é mantida", () => {
  const d = join(tmp, "units-antigas"), alvo = join(d, "atlas-entrada.service"), antiga = "[Service]\nExecStart=/pasta/antiga\n";
  mkdirSync(d); writeFileSync(alvo, antiga);
  const rodar = (...extra: string[]) => execFileSync(process.execPath, ["src/instalar.ts", "--sem-build", "--sem-banco", "--destino", d, ...extra], {
    cwd: RAIZ, env: { ...process.env, ATLAS_PACOTES: "", ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: SEG, ATLAS_PACOTE: "decl" }, encoding: "utf8" });
  rodar();
  assert.equal(readFileSync(alvo, "utf8"), antiga);
  rodar("--sobrescrever");
  assert.ok(readFileSync(alvo, "utf8").includes(join(RAIZ, "src", "entrada", "main.ts")));
  assert.equal(readFileSync(`${alvo}.antes`, "utf8"), antiga);
  assert.equal(readdirSync(d).filter((n) => n.endsWith(".antes")).length, 1, "cópia só do que mudou");
});
