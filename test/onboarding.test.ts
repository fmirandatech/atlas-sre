import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectarAgente, salvarChave, marcarAgente } from "../src/entrada/agente.ts";
import { pastasComProjeto } from "../src/core/descoberta-pastas.ts";
import { registrarPacote } from "../src/core/registrar-pacote.ts";
import { lerRegistro } from "../src/registro.ts";

test("detectarAgente: login do Claude Code, chave no secrets.env, estado salvo", () => {
  const home = mkdtempSync(join(tmpdir(), "ag-")), cfg = join(home, ".config", "atlas");
  mkdirSync(cfg, { recursive: true });
  let d = detectarAgente(home, cfg);
  assert.deepEqual(d.claude, { login: false, chave: false });
  assert.equal(d.pronto, false);
  mkdirSync(join(home, ".claude")); writeFileSync(join(home, ".claude", ".credentials.json"), "{}");
  assert.equal(detectarAgente(home, cfg).claude.login, true);
  salvarChave(cfg, "sk-ant-teste-123");
  assert.equal(statSync(join(cfg, "secrets.env")).mode & 0o777, 0o600);
  assert.match(readFileSync(join(cfg, "secrets.env"), "utf8"), /^ANTHROPIC_API_KEY=sk-ant-teste-123$/m);
  salvarChave(cfg, "sk-ant-outra");
  assert.equal((readFileSync(join(cfg, "secrets.env"), "utf8").match(/ANTHROPIC_API_KEY=/g) ?? []).length, 1);
  assert.throws(() => salvarChave(cfg, "com espaço\nquebra"));
  d = detectarAgente(home, cfg);
  assert.equal(d.claude.chave, true);
  assert.equal(JSON.stringify(d).includes("sk-ant"), false, "a chave nunca volta na detecção");
  marcarAgente(cfg, { via: "claude", testado_em: "agora" });
  assert.equal(detectarAgente(home, cfg).pronto, true);
});

test("pastasComProjeto: git, CLAUDE.md, AGENTS.md e package.json, com os sinais; sem ocultas nem node_modules", () => {
  const home = mkdtempSync(join(tmpdir(), "pp-"));
  const loja = join(home, "Projects", "loja"); mkdirSync(join(loja, ".git"), { recursive: true });
  writeFileSync(join(loja, ".git", "config"), '[remote "origin"]\n\turl = git@gitlab.exemplo.com:x/loja.git\n');
  writeFileSync(join(loja, "CLAUDE.md"), "x"); writeFileSync(join(loja, "package.json"), "{}");
  const infra = join(home, "Work", "infra"); mkdirSync(infra, { recursive: true }); writeFileSync(join(infra, "AGENTS.md"), "x"); writeFileSync(join(infra, "main.tf"), "");
  mkdirSync(join(home, ".oculta", "x"), { recursive: true }); writeFileSync(join(home, ".oculta", "x", "CLAUDE.md"), "x");
  mkdirSync(join(home, "Projects", "loja2", "node_modules", "pkg"), { recursive: true }); writeFileSync(join(home, "Projects", "loja2", "node_modules", "pkg", "package.json"), "{}");
  mkdirSync(join(home, "Documents")); 
  const r = pastasComProjeto(home, []);
  assert.deepEqual(r.map((x) => x.nome).sort(), ["infra", "loja"]);
  const l = r.find((x) => x.nome === "loja")!;
  assert.ok(l.sinais.includes("Claude Code (CLAUDE.md)") && l.sinais.includes("git: gitlab.exemplo.com") && l.sinais.includes("Node"));
  assert.ok(r.find((x) => x.nome === "infra")!.sinais.includes("Codex (AGENTS.md)"));
  assert.deepEqual(pastasComProjeto(home, [loja]).map((x) => x.nome), ["infra"], "pasta que já é pacote some");
});

test("registrarPacote: pasta boa vira pacote atrás da entrada, com pacote.yaml; pasta ruim é recusada", () => {
  const base = mkdtempSync(join(tmpdir(), "rp-")), home = join(base, "home");
  const proj = join(home, "Projects", "loja"); mkdirSync(proj, { recursive: true });
  const registro = join(base, "pacotes.yaml");
  const p = registrarPacote({ registro, home, raizAtlas: join(base, "atlas"), pasta: proj, portaLivre: () => true });
  assert.equal(p.id, "loja"); assert.equal(p.atras_da_entrada, true);
  assert.match(readFileSync(join(proj, ".atlas", "pacote.yaml"), "utf8"), /nome: loja/);
  assert.equal(lerRegistro(registro).length, 1);
  assert.throws(() => registrarPacote({ registro, home, raizAtlas: join(base, "atlas"), pasta: proj, portaLivre: () => true }), /já é do pacote/);
  assert.throws(() => registrarPacote({ registro, home, raizAtlas: join(base, "atlas"), pasta: home, portaLivre: () => true }), /HOME/);
});

test("pastasComProjeto: .claude só com settings.local.json não faz projeto; .claude com agentes conta, com o rótulo certo", () => {
  const home = mkdtempSync(join(tmpdir(), "pc-"));
  const projetos = join(home, "Projects"); mkdirSync(join(projetos, ".claude"), { recursive: true }); writeFileSync(join(projetos, ".claude", "settings.local.json"), "{}");
  const app = join(projetos, "app"); mkdirSync(join(app, ".claude", "agents"), { recursive: true });
  const r = pastasComProjeto(home, []);
  assert.deepEqual(r.map((x) => x.nome), ["app"]);
  assert.deepEqual(r[0].sinais, ["Claude Code (pasta .claude)"]);
});

test("registrarPacote: aceita ~/ e barra no fim, e grava o caminho absoluto", () => {
  const base = mkdtempSync(join(tmpdir(), "rt-")), home = join(base, "home");
  const proj = join(home, "Projects", "loja-web"); mkdirSync(proj, { recursive: true });
  const registro = join(base, "pacotes.yaml");
  const p = registrarPacote({ registro, home, raizAtlas: join(base, "atlas"), pasta: " ~/Projects/loja-web/ ", portaLivre: () => true });
  assert.equal(p.pasta, proj);
  assert.equal(lerRegistro(registro)[0].pasta, proj);
});
