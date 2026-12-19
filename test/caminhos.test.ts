import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sugerirCaminhos } from "../src/core/caminhos.ts";

function arvore() {
  const raiz = mkdtempSync(join(tmpdir(), "cam-"));
  const pac = join(raiz, "pacote");
  mkdirSync(join(pac, "src", "util"), { recursive: true });
  mkdirSync(join(pac, "docs")); mkdirSync(join(pac, "node_modules", "x"), { recursive: true }); mkdirSync(join(pac, ".git")); mkdirSync(join(pac, ".github"));
  mkdirSync(join(pac, "Minha Pasta"));
  writeFileSync(join(pac, "src", "app.ts"), ""); writeFileSync(join(pac, "src", "api.ts"), ""); writeFileSync(join(pac, "README.md"), ""); writeFileSync(join(pac, ".env"), "");
  mkdirSync(join(raiz, "fora")); writeFileSync(join(raiz, "fora", "segredo.txt"), "");
  symlinkSync(join(raiz, "fora"), join(pac, "atalho"));
  return { raiz, pac };
}

test("modo pacote: lista a raiz com pastas primeiro, sem node_modules, .git nem ocultas", () => {
  const { pac } = arvore();
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "", modo: "pacote" }),
    [{ caminho: "docs/", pasta: true }, { caminho: "Minha Pasta/", pasta: true }, { caminho: "src/", pasta: true }, { caminho: "README.md", pasta: false }]);
});

test("modo pacote: filtra pelo prefixo sem diferenciar maiúsculas e entra nas pastas", () => {
  const { pac } = arvore();
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "src/a", modo: "pacote" }).map((x) => x.caminho), ["src/api.ts", "src/app.ts"]);
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "src/", modo: "pacote" }).map((x) => x.caminho), ["src/util/", "src/api.ts", "src/app.ts"]);
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "readme", modo: "pacote" }).map((x) => x.caminho), ["README.md"]);
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "minha", modo: "pacote" }).map((x) => x.caminho), ["Minha Pasta/"]);
});

test("modo pacote: oculta só quando o prefixo começa com ponto; .git nunca", () => {
  const { pac } = arvore();
  assert.deepEqual(sugerirCaminhos({ base: pac, q: ".", modo: "pacote" }).map((x) => x.caminho), [".github/", ".env"]);
});

test("nada fora da base: .., absoluto de fora e link simbólico para fora", () => {
  const { raiz, pac } = arvore();
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "../", modo: "pacote" }), []);
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "src/../../fora/", modo: "pacote" }), []);
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "/etc/", modo: "pacote" }), []);
  assert.deepEqual(sugerirCaminhos({ base: pac, q: join(raiz, "fora") + "/", modo: "pacote" }), []);
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "atalho/", modo: "pacote" }), []);
  assert.ok(!sugerirCaminhos({ base: pac, q: "", modo: "pacote" }).some((x) => x.caminho.startsWith("atalho")));
  assert.deepEqual(sugerirCaminhos({ base: pac, q: "nao-existe/", modo: "pacote" }), []);
});

test("pasta sem leitura: lista vazia, sem erro", () => {
  const { pac } = arvore();
  const fechada = join(pac, "fechada"); mkdirSync(fechada); chmodSync(fechada, 0o000);
  try { assert.deepEqual(sugerirCaminhos({ base: pac, q: "fechada/", modo: "pacote" }), []); } finally { chmodSync(fechada, 0o755); }
});

test("limite de 30", () => {
  const { pac } = arvore();
  for (let i = 0; i < 40; i++) writeFileSync(join(pac, "docs", `n${String(i).padStart(2, "0")}.md`), "");
  assert.equal(sugerirCaminhos({ base: pac, q: "docs/", modo: "pacote" }).length, 30);
});

test("modo casa: só pastas, com ~/, sem ocultas nem sensíveis; aceita ~ e absoluto dentro do HOME", () => {
  const home = mkdtempSync(join(tmpdir(), "casa-"));
  mkdirSync(join(home, "Projects", "loja"), { recursive: true }); mkdirSync(join(home, "Projects", "api")); writeFileSync(join(home, "Projects", "notas.txt"), "");
  mkdirSync(join(home, ".ssh")); mkdirSync(join(home, ".config")); mkdirSync(join(home, "Work"));
  const b = { base: home, modo: "casa" as const, bloqueadas: [".ssh", ".config"] };
  assert.deepEqual(sugerirCaminhos({ ...b, q: "" }).map((x) => x.caminho), ["~/Projects/", "~/Work/"]);
  assert.deepEqual(sugerirCaminhos({ ...b, q: "~/" }).map((x) => x.caminho), ["~/Projects/", "~/Work/"]);
  assert.deepEqual(sugerirCaminhos({ ...b, q: "~/Projects/" }).map((x) => x.caminho), ["~/Projects/api/", "~/Projects/loja/"]);
  assert.deepEqual(sugerirCaminhos({ ...b, q: "~/pro" }).map((x) => x.caminho), ["~/Projects/"]);
  assert.deepEqual(sugerirCaminhos({ ...b, q: home + "/Projects/l" }).map((x) => x.caminho), ["~/Projects/loja/"]);
  assert.deepEqual(sugerirCaminhos({ ...b, q: "~/." }), []);
  assert.deepEqual(sugerirCaminhos({ ...b, q: "~/.ssh/" }), []);
  assert.deepEqual(sugerirCaminhos({ ...b, q: "~/../" }), []);
});

test("revisão: no modo casa, atalho para pasta oculta ou sensível não aparece nem deixa entrar", () => {
  const home = mkdtempSync(join(tmpdir(), "casa-ln-"));
  mkdirSync(join(home, ".ssh")); writeFileSync(join(home, ".ssh", "id_rsa"), ""); mkdirSync(join(home, "Projects"));
  symlinkSync(join(home, ".ssh"), join(home, "chaves"));
  const b = { base: home, modo: "casa" as const, bloqueadas: [".ssh"] };
  assert.deepEqual(sugerirCaminhos({ ...b, q: "" }).map((x) => x.caminho), ["~/Projects/"]);
  assert.deepEqual(sugerirCaminhos({ ...b, q: "~/chaves/" }), []);
});

test("modo casa: pasta com nome de credencial, segredo, senha, token, chave, cofre ou certificado não aparece", () => {
  const home = mkdtempSync(join(tmpdir(), "casa-"));
  for (const n of ["credenciais", "Credentials", "segredos", "senhas", "tokens", "chaves-ssh", "cofre", "certs", "vault", "carteira", "Projects", "Documentos"]) mkdirSync(join(home, n));
  mkdirSync(join(home, "Projects", "credenciais-do-app"));
  const nomes = sugerirCaminhos({ base: home, q: "", modo: "casa", bloqueadas: [] }).map((s) => s.caminho);
  assert.deepEqual(nomes.sort(), ["~/Documentos/", "~/Projects/"]);
  // Dentro de uma pasta liberada, a mesma regra vale.
  assert.deepEqual(sugerirCaminhos({ base: home, q: "Projects/", modo: "casa", bloqueadas: [] }).map((s) => s.caminho), []);
  // E pedir direto não abre: ~/credenciais/ não lista nada.
  assert.deepEqual(sugerirCaminhos({ base: home, q: "credenciais/", modo: "casa", bloqueadas: [] }), []);
});
