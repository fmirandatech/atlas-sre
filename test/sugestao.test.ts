import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sugerirPacote, escreverPacoteYaml } from "../src/core/sugestao.ts";

const temMise = (() => { try { execFileSync("mise", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const pasta = () => mkdtempSync(join(tmpdir(), "sugestao-"));

test("pasta vazia: avisos de mise e CLAUDE.md, sem CLIs", () => {
  const s = sugerirPacote(pasta());
  assert.deepEqual(s.clis, []);
  assert.deepEqual(s.integracoes, []);
  assert.equal(s.existente, false);
  assert.ok(s.avisos.some((a) => a.includes(".mise.toml")));
  assert.ok(s.avisos.some((a) => a.includes("CLAUDE.md")));
  assert.match(s.yaml, /^nome: /m);
});

test("servidores do .mcp.json viram integrações", () => {
  const p = pasta();
  writeFileSync(join(p, ".mcp.json"), JSON.stringify({ mcpServers: { jira: { command: "x" }, grafana: { url: "http://x" } } }));
  writeFileSync(join(p, "CLAUDE.md"), "# contexto");
  const s = sugerirPacote(p);
  assert.deepEqual(s.integracoes, ["jira", "grafana"]);
  assert.ok(!s.avisos.some((a) => a.includes("CLAUDE.md")));
});

test("CLIs pela credencial que o mise declara, e terraform por *.tf", { skip: !temMise && "sem mise no PATH" }, () => {
  const p = pasta();
  writeFileSync(join(p, ".mise.toml"), '[env]\nKUBECONFIG = "/x/kube"\n');
  writeFileSync(join(p, "main.tf"), "");
  process.env.MISE_TRUSTED_CONFIG_PATHS = p;
  try { assert.deepEqual(sugerirPacote(p).clis, ["helm", "kubectl", "terraform"]); }
  finally { delete process.env.MISE_TRUSTED_CONFIG_PATHS; }
});

test("mise não confiado vira aviso com mise trust", { skip: !temMise && "sem mise no PATH" }, () => {
  const p = pasta();
  writeFileSync(join(p, ".mise.toml"), '[env]\nKUBECONFIG = "/x/kube"\n');
  assert.ok(sugerirPacote(p).avisos.some((a) => a.includes("mise trust")));
});

test("pacote.yaml existente: nome, descrição e CLIs vêm dele", () => {
  const p = pasta(); mkdirSync(join(p, ".atlas"));
  writeFileSync(join(p, ".atlas", "pacote.yaml"), "nome: Cliente X\ndescricao: d\nclis: [glab]\n");
  const s = sugerirPacote(p);
  assert.equal(s.existente, true);
  assert.equal(s.nome, "Cliente X");
  assert.deepEqual(s.clis, ["glab"]);
});

test("escreverPacoteYaml: cria .atlas e não sobrescreve sem pedir", () => {
  const p = pasta();
  escreverPacoteYaml(p, "nome: A\n", false);
  assert.equal(readFileSync(join(p, ".atlas", "pacote.yaml"), "utf8"), "nome: A\n");
  assert.throws(() => escreverPacoteYaml(p, "nome: B\n", false), /já existe/);
  escreverPacoteYaml(p, "nome: B\n", true);
  assert.equal(readFileSync(join(p, ".atlas", "pacote.yaml"), "utf8"), "nome: B\n");
});

test("escreverPacoteYaml: .atlas que é symlink é recusado", async () => {
  const { symlinkSync, existsSync } = await import("node:fs");
  const p = pasta(); const fora = pasta();
  symlinkSync(fora, join(p, ".atlas"));
  assert.throws(() => escreverPacoteYaml(p, "nome: A\n", true), /symlink|link/);
  assert.equal(existsSync(join(fora, "pacote.yaml")), false);
});
