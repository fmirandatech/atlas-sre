import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { validarRegistro, lerRegistro, doRegistro } from "../src/registro.ts";

const base = mkdtempSync(join(tmpdir(), "registro-"));
const a = join(base, "a"); const b = join(base, "b");
mkdirSync(a); mkdirSync(b);
const ok = (over: Record<string, unknown> = {}) => ({ pacotes: [
  { id: "cliente-a", nome: "Cliente A", pasta: a, banco: "atlas_a", porta_core: 8789, porta_web: 8788 },
  { id: "cliente-b", nome: "Cliente B", pasta: b, banco: "atlas_b", porta_core: 8799, porta_web: 8798, ...over },
] });

test("registro válido", () => {
  const r = validarRegistro(ok());
  assert.deepEqual(r.map((p) => p.id), ["cliente-a", "cliente-b"]);
  assert.equal(r[1].porta_web, 8798);
});

test("~ na pasta vira a home", () => {
  const r = validarRegistro({ pacotes: [{ id: "h", nome: "H", pasta: "~", banco: "atlas_h", porta_core: 9001, porta_web: 9002 }] });
  assert.equal(r[0].pasta, homedir());
});

test("porta repetida falha", () => {
  assert.throws(() => validarRegistro(ok({ porta_web: 8788 })), /8788.*cliente-a.*cliente-b|8788.*cliente-b.*cliente-a/s);
});

test("id inválido falha", () => {
  assert.throws(() => validarRegistro(ok({ id: "Banco X" })), /Banco X/);
});

test("a package whose folder is gone does not take the others down: only it fails, and says why", () => {
  const arq = join(base, "sem-pasta.yaml");
  writeFileSync(arq, `pacotes:\n  - { id: cliente-a, nome: A, pasta: ${a}, banco: atlas_a, porta_core: 8789, porta_web: 8788 }\n  - { id: cliente-b, nome: B, pasta: /nao/existe/b, banco: atlas_b, porta_core: 8799, porta_web: 8798 }\n`);
  const r = lerRegistro(arq);
  assert.deepEqual(r.map((p) => p.id), ["cliente-a", "cliente-b"]);
  assert.equal(doRegistro("cliente-a", r).pasta, a);
  assert.throws(() => doRegistro("cliente-b", r), /cliente-b.*\/nao\/existe\/b não existe/);
});

test("arquivo ausente é lista vazia", () => {
  assert.deepEqual(lerRegistro(join(base, "nao-existe.yaml")), []);
});

test("lerRegistro lê o yaml e doRegistro acha pelo id", () => {
  const arq = join(base, "pacotes.yaml");
  writeFileSync(arq, `pacotes:\n  - { id: cliente-a, nome: Cliente A, pasta: ${a}, banco: atlas_a, porta_core: 8789, porta_web: 8788 }\n`);
  const r = lerRegistro(arq);
  assert.equal(doRegistro("cliente-a", r).banco, "atlas_a");
  assert.throws(() => doRegistro("outro", r), /outro/);
});

// ---- 2D: registro gravável ----
import { novoPacote, validarPastaDoPacote, gravarRegistro } from "../src/registro.ts";

test("novoPacote: id e banco pela pasta, primeiro par de portas livre", () => {
  const regs = validarRegistro(ok());
  const pasta = join(base, "Minha Pasta"); mkdirSync(pasta);
  const p = novoPacote(regs, { nome: "Minha", pasta }, (n) => n !== 8808);
  assert.equal(p.id, "minha-pasta");
  assert.equal(p.banco, "atlas_minha_pasta");
  assert.deepEqual([p.porta_web, p.porta_core], [8818, 8819]);
  assert.equal(novoPacote(regs, { nome: "x", pasta, id: "outro" }, () => true).porta_web, 8808);
});

test("novoPacote: recusa id repetido, pasta repetida, dentro ou contendo outra", () => {
  const regs = validarRegistro(ok());
  const livre = () => true;
  const nova = join(base, "nova"); mkdirSync(nova, { recursive: true });
  assert.throws(() => novoPacote(regs, { nome: "x", pasta: nova, id: "cliente-a" }, livre), /id/);
  assert.throws(() => novoPacote(regs, { nome: "x", pasta: a }, livre), /pasta/);
  const dentro = join(a, "sub"); mkdirSync(dentro, { recursive: true });
  assert.throws(() => novoPacote(regs, { nome: "x", pasta: dentro }, livre), /dentro/);
  assert.throws(() => novoPacote(regs, { nome: "x", pasta: base }, livre), /contém/);
  assert.throws(() => novoPacote(regs, { nome: "x", pasta: nova, id: 'a";drop' }, livre), /id/);
});

test("validarPastaDoPacote: recusa raiz, HOME, raiz do Atlas, relativo e inexistente", () => {
  const ctx = { home: base, raizAtlas: b };
  for (const p of ["/", base, b, "relativa/x", join(base, "nao-existe")]) assert.ok(validarPastaDoPacote(p, [], ctx), p);
  const boa = join(base, "boa"); mkdirSync(boa, { recursive: true });
  assert.equal(validarPastaDoPacote(boa, [], ctx), null);
});

test("gravarRegistro: ida e volta, com o comentário de cabeçalho", () => {
  const arq = join(base, "pacotes.yaml");
  const regs = validarRegistro(ok());
  gravarRegistro(regs, arq);
  assert.deepEqual(lerRegistro(arq), regs);
  assert.match(readFileSync(arq, "utf8"), /^# /);
});

// ---- Revisão final do 2D ----
import { symlinkSync } from "node:fs";
test("validarPastaDoPacote: symlink é resolvido e pastas sensíveis do HOME são recusadas", () => {
  const home = join(base, "home-r"); mkdirSync(join(home, ".config"), { recursive: true }); mkdirSync(join(home, ".ssh"));
  const regs = validarRegistro(ok());
  const ctx = { home, raizAtlas: join(base, "atlas-r") };
  const paraHome = join(base, "link-home"); symlinkSync(home, paraHome);
  const sub = join(a, "sub-r"); mkdirSync(sub, { recursive: true });
  const paraDentro = join(base, "link-dentro"); symlinkSync(sub, paraDentro);
  for (const p of [paraHome, paraDentro, join(home, ".config"), join(home, ".ssh"), base]) assert.ok(validarPastaDoPacote(p, regs, ctx), p);
});

test("registro: dois pacotes no mesmo banco são recusados", () => {
  assert.throws(() => validarRegistro(ok({ banco: "atlas_a" })), /banco/);
});

test("mensageiro: the registry keeps who may send to whom, only with packages that exist, and saving keeps it", async () => {
  const { gravarRegistro } = await import("../src/registro.ts");
  const r = validarRegistro({ pacotes: [
    { id: "loja", nome: "Loja", pasta: a, banco: "atlas_loja", porta_core: 9101, porta_web: 9102, mensageiro: { manda_para: ["infra"] } },
    { id: "infra", nome: "Infra", pasta: b, banco: "atlas_infra", porta_core: 9201, porta_web: 9202, mensageiro: { recebe_de: ["loja"] } },
  ] });
  assert.deepEqual(r[0].mensageiro, { manda_para: ["infra"], recebe_de: [] });
  assert.deepEqual(r[1].mensageiro, { manda_para: [], recebe_de: ["loja"] });
  assert.throws(() => validarRegistro({ pacotes: [{ id: "loja", nome: "Loja", pasta: a, banco: "atlas_loja", porta_core: 9101, porta_web: 9102, mensageiro: { manda_para: ["nao-existe"] } }] }), /nao-existe/);
  assert.throws(() => validarRegistro({ pacotes: [{ id: "loja", nome: "Loja", pasta: a, banco: "atlas_loja", porta_core: 9101, porta_web: 9102, mensageiro: { manda_para: ["loja"] } }] }), /si mesmo|próprio/);
  const arq = join(base, "com-mensageiro.yaml");
  gravarRegistro(r, arq);
  assert.deepEqual(lerRegistro(arq)[0].mensageiro, { manda_para: ["infra"], recebe_de: [] });
  assert.equal(validarRegistro(ok())[0].mensageiro, undefined);
});
