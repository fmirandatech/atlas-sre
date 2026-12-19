import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pastaDeSegredos } from "./fixtures/segredos.ts";
const SEG = pastaDeSegredos("decl");

const RAIZ = join(import.meta.dirname, "..");
const EXTERNO = join(import.meta.dirname, "fixtures", "pacote-externo");
const DECL = join(import.meta.dirname, "fixtures", "pacote-declarativo");
const reg = join(mkdtempSync(join(tmpdir(), "inst-")), "pacotes.yaml");
writeFileSync(reg, `pacotes:
  - { id: externo, nome: Externo, pasta: ${EXTERNO}, banco: atlas_ext, porta_core: 9101, porta_web: 9102 }
  - { id: decl, nome: Declarativo do registro, pasta: ${DECL}, banco: atlas_decl, porta_core: 9201, porta_web: 9202 }
`);

/** Roda um trecho num processo novo (o config é lido na importação) e devolve o JSON que ele imprime. */
function rodar(env: Record<string, string>, codigo: string): any {
  const saida = execFileSync(process.execPath, ["--input-type=module", "-e", codigo], {
    cwd: RAIZ, env: { ...process.env, ATLAS_PACOTES: "", ...env }, encoding: "utf8",
  });
  return JSON.parse(saida.trim().split("\n").pop()!);
}

const LER = `
const { config } = await import("./src/config.ts");
const { pacotes, resumoDosPacotes } = await import("./src/core/pacote.ts");
console.log(JSON.stringify({ banco: config.db.database, core: config.core.port, publica: config.core.portaPublica, web: config.dashboard.port, ids: pacotes.map((p) => p.id), nomes: pacotes.map((p) => p.nome), atual: resumoDosPacotes().pacote_atual }));
process.exit(0);`;

test("instância usa banco e portas do registro e carrega só o seu pacote (o outro do registro fica de fora)", () => {
  const r = rodar({ ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: SEG, ATLAS_PACOTE: "decl" }, LER);
  assert.deepEqual([r.banco, r.core, r.publica, r.web], ["atlas_decl", 9201, 9201, 9202]);
  assert.deepEqual(r.ids, ["decl"]);
  assert.deepEqual(r.atual, { id: "decl", nome: "Cliente Declarativo" });
});

test("pacote só com .atlas/pacote.yaml sobe com nome e descrição; o id vem do registro", () => {
  const r = rodar({ ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: SEG, ATLAS_PACOTE: "decl" }, LER);
  assert.deepEqual(r.ids, ["decl"]);
  assert.deepEqual(r.nomes, ["Cliente Declarativo"]);
});

test("sem ATLAS_PACOTE nada muda", () => {
  const r = rodar({ ATLAS_REGISTRO: reg, ATLAS_SEGREDOS_DIR: SEG, ATLAS_PACOTE: "" }, LER);
  assert.deepEqual(r.ids, []);
  assert.equal(r.atual, null);
});
