import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { editarPacoteYaml, lerPacoteYaml, mcpDesligados, boardEscolhido } from "../src/core/pacote-yaml.ts";

test("editarPacoteYaml: preserva comentários e ordem; desligados e board", () => {
  const p = mkdtempSync(join(tmpdir(), "py-")); mkdirSync(join(p, ".atlas"));
  writeFileSync(join(p, ".atlas", "pacote.yaml"), "# meu pacote\nnome: Loja # o nome\nchamados:\n  tipo: x\n");
  editarPacoteYaml(p, (d) => { d.setIn(["mcp", "desligados"], ["claude.ai Gmail"]); d.setIn(["board", "tipo"], "jira"); });
  const t = readFileSync(join(p, ".atlas", "pacote.yaml"), "utf8");
  assert.match(t, /^# meu pacote/); assert.match(t, /nome: Loja # o nome/);
  assert.ok(t.indexOf("chamados:") < t.indexOf("mcp:"));
  assert.deepEqual(mcpDesligados(p), ["claude.ai Gmail"]);
  assert.equal(boardEscolhido(p), "jira");
  assert.equal(lerPacoteYaml(p).nome, "Loja");
  assert.ok(!existsSync(join(p, ".atlas", "pacote.yaml.tmp")));
});

test("sem pacote.yaml: cria só com a seção nova; sem nada, listas vazias", () => {
  const p = mkdtempSync(join(tmpdir(), "py-"));
  assert.deepEqual(mcpDesligados(p), []); assert.equal(boardEscolhido(p), null);
  editarPacoteYaml(p, (d) => d.setIn(["mcp", "desligados"], ["x"]));
  assert.deepEqual(mcpDesligados(p), ["x"]);
});

test("symlink no .atlas é recusado; board inválido é ignorado", () => {
  const p = mkdtempSync(join(tmpdir(), "py-")), fora = mkdtempSync(join(tmpdir(), "fora-"));
  symlinkSync(fora, join(p, ".atlas"));
  assert.throws(() => editarPacoteYaml(p, (d) => d.set("a", 1)), /symlink/);
  const q = mkdtempSync(join(tmpdir(), "py-")); mkdirSync(join(q, ".atlas"));
  writeFileSync(join(q, ".atlas", "pacote.yaml"), "board:\n  tipo: trello\nmcp:\n  desligados: oi\n");
  assert.equal(boardEscolhido(q), null); assert.deepEqual(mcpDesligados(q), []);
});

test("revisão: um pacote.yaml.tmp plantado como atalho não é seguido", async () => {
  const p = mkdtempSync(join(tmpdir(), "py-")), alvo = join(mkdtempSync(join(tmpdir(), "alvo-")), "bashrc");
  mkdirSync(join(p, ".atlas")); writeFileSync(alvo, "original\n");
  symlinkSync(alvo, join(p, ".atlas", "pacote.yaml.tmp"));
  editarPacoteYaml(p, (d) => d.setIn(["board", "tipo"], "jira"));
  assert.equal(readFileSync(alvo, "utf8"), "original\n");
  assert.equal(boardEscolhido(p), "jira");
});

test("revisão: religar o último MCP tira a seção mcp vazia", async () => {
  const { gravarDesligados } = await import("../src/core/pacote-yaml.ts");
  const p = mkdtempSync(join(tmpdir(), "py-"));
  gravarDesligados(p, ["banco"]); gravarDesligados(p, []);
  assert.doesNotMatch(readFileSync(join(p, ".atlas", "pacote.yaml"), "utf8"), /mcp/);
});

test("liberados: grava, lê e tira a seção vazia", async () => {
  const { gravarLiberados, mcpLiberados } = await import("../src/core/pacote-yaml.ts");
  const p = mkdtempSync(join(tmpdir(), "py-"));
  assert.deepEqual(mcpLiberados(p), []);
  gravarLiberados(p, ["grafana", "GitLab"]);
  assert.deepEqual(mcpLiberados(p), ["GitLab", "grafana"]);
  gravarLiberados(p, []);
  assert.doesNotMatch(readFileSync(join(p, ".atlas", "pacote.yaml"), "utf8"), /mcp/);
});
