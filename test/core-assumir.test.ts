/** Assumir a sessão: validação da configuração e comando personalizado. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { validarAssumir, montarPersonalizado, rotuloDoModo, TERMINAIS } from "../src/core/assumir.ts";

const s = { cmd: "cd /x && claude --resume abc", cwd: "/x", titulo: "missão 9 · OPS-1", sessao: "abc", argv: ["claude", "--resume", "abc"] };

test("valida modo, terminal, sessão tmux e comando personalizado", () => {
  assert.deepEqual(validarAssumir({ modo: "herdr" }), { modo: "herdr", terminal: "padrao", tmux_sessao: "atlas", comando: "" });
  assert.equal(validarAssumir({ modo: "terminal", terminal: "foot" }).terminal, "foot");
  assert.throws(() => validarAssumir({ modo: "telnet" }), /modo desconhecido/);
  assert.throws(() => validarAssumir({ modo: "terminal", terminal: "xyz" }), /terminal desconhecido/);
  assert.throws(() => validarAssumir({ modo: "tmux", tmux_sessao: "a b;rm" }), /sessão tmux/);
  assert.throws(() => validarAssumir({ modo: "personalizado", comando: "wezterm start" }), /\{cmd\}/);
  assert.throws(() => validarAssumir({ modo: "personalizado", comando: "a {cmd}\nrm -rf /" }), /uma linha/);
});

test("comando personalizado: marcadores entre aspas, título com aspas não quebra o shell", () => {
  const c = montarPersonalizado("wezterm cli spawn --cwd {cwd} -- bash -lc {cmd}", { ...s, cwd: "/a b" });
  assert.ok(c.startsWith("wezterm cli spawn --cwd '/a b' -- bash -lc 'cd /x && claude --resume abc; exec"), c);
  const t = montarPersonalizado("echo {titulo}", { ...s, titulo: "it's" });
  assert.equal(t, `echo 'it'\\''s'`);
});

test("rótulo do botão segue o modo", () => {
  assert.equal(rotuloDoModo({ modo: "herdr", terminal: "padrao", tmux_sessao: "atlas", comando: "" }), "assumir no Herdr");
  assert.equal(rotuloDoModo({ modo: "terminal", terminal: "foot", tmux_sessao: "atlas", comando: "" }), "assumir no foot");
  assert.equal(rotuloDoModo({ modo: "copiar", terminal: "padrao", tmux_sessao: "atlas", comando: "" }), "copiar comando");
  assert.ok(TERMINAIS.foot.argv(s).includes("--working-directory"));
});

test("gravarAssumir: grava no arquivo geral e tira a escolha do arquivo do pacote (o geral passa a valer)", async () => {
  const { gravarAssumir, escolherAssumir } = await import("../src/core/assumir.ts");
  const { mkdtempSync, writeFileSync, readFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const { parse } = await import("yaml");
  const d = mkdtempSync(join(tmpdir(), "as-")), geral = join(d, "atlas.config.yaml"), pacote = join(d, "atlas.config-banco.yaml");
  writeFileSync(geral, "# geral\noperador: ana\n");
  writeFileSync(pacote, "# do banco\nassumir:\n  modo: tmux\nmissoes:\n  teto_usd: 3\n");
  gravarAssumir({ modo: "herdr", terminal: "padrao", tmux_sessao: "atlas", comando: "" }, pacote, geral);
  const g = parse(readFileSync(geral, "utf8")), p = parse(readFileSync(pacote, "utf8"));
  assert.equal(g.assumir.modo, "herdr"); assert.equal(g.operador, "ana");
  assert.equal(p.assumir, undefined); assert.equal(p.missoes.teto_usd, 3);
  assert.match(readFileSync(pacote, "utf8"), /# do banco/);
  assert.equal(escolherAssumir(p.assumir, g.assumir).modo, "herdr");
});

test("a sessão assumida diz de que pacote é (ATLAS_SESSAO_PACOTE): o programa atlas só deixa ler o próprio pacote", async () => {
  const { argvComPacote, cmdComPacote } = await import("../src/core/assumir.ts");
  assert.deepEqual(argvComPacote(["claude", "--resume", "abc"], "loja"), ["env", "ATLAS_SESSAO_PACOTE=loja", "claude", "--resume", "abc"]);
  assert.deepEqual(argvComPacote(["claude", "--resume", "abc"], null), ["claude", "--resume", "abc"]);
  assert.equal(cmdComPacote("cd '/x' && claude --resume abc", "loja"), "cd '/x' && ATLAS_SESSAO_PACOTE=loja claude --resume abc");
  assert.equal(cmdComPacote("cd '/x' && claude --resume abc", null), "cd '/x' && claude --resume abc");
  assert.throws(() => argvComPacote(["claude"], "loja; rm -rf ~"));
});
