import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ambienteLimpo, envDoMise, contextoPessoal } from "../src/core/motores/ambiente.ts";

const temMise = (() => { try { execFileSync("mise", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();

test("só passa o permitido", () => {
  const r = ambienteLimpo({ PATH: "/usr/bin", HOME: "/h", LC_ALL: "pt_BR.UTF-8", SSH_AUTH_SOCK: "/s", ATLAS_DB_PASSWORD: "x", CLAUDE_CODE_OAUTH_TOKEN: "t", ATLAS_PACOTE: "a", OUTRA: "y" }, {}, { ATLAS_MISSAO_ID: "7" });
  assert.deepEqual(r, { PATH: "/usr/bin", HOME: "/h", LC_ALL: "pt_BR.UTF-8", ATLAS_MISSAO_ID: "7" });
});

test("o pacote pode declarar o agente SSH e vence o sistema", () => {
  const r = ambienteLimpo({ PATH: "/usr/bin", SSH_AUTH_SOCK: "/do-sistema" }, { SSH_AUTH_SOCK: "/do-pacote", PATH: "/mise/bin:/usr/bin" }, {});
  assert.equal(r.SSH_AUTH_SOCK, "/do-pacote");
  assert.equal(r.PATH, "/mise/bin:/usr/bin");
});

test("sem arquivos do mise, nada", () => {
  assert.deepEqual(envDoMise(mkdtempSync(join(tmpdir(), "sem-mise-"))), {});
});

test("mise com [env] devolve o ambiente do pacote", { skip: !temMise && "mise não está no PATH" }, () => {
  const p = mkdtempSync(join(tmpdir(), "com-mise-"));
  writeFileSync(join(p, ".mise.toml"), '[env]\nAMBIENTE_TESTE = "ok"\n');
  const antes = process.env.MISE_TRUSTED_CONFIG_PATHS;
  process.env.MISE_TRUSTED_CONFIG_PATHS = p;
  try { assert.equal(envDoMise(p).AMBIENTE_TESTE, "ok"); } finally { if (antes === undefined) delete process.env.MISE_TRUSTED_CONFIG_PATHS; else process.env.MISE_TRUSTED_CONFIG_PATHS = antes; }
});

test("mise não confiado falha dizendo para rodar mise trust", { skip: !temMise && "mise não está no PATH" }, () => {
  const p = mkdtempSync(join(tmpdir(), "nao-confiado-"));
  writeFileSync(join(p, ".mise.toml"), '[env]\nX = "1"\n');
  assert.throws(() => envDoMise(p), /mise trust/);
});

test("contexto pessoal: ausente, normal e acima do teto", () => {
  const d = mkdtempSync(join(tmpdir(), "pessoal-"));
  assert.equal(contextoPessoal(join(d, "nao.md")), "");
  writeFileSync(join(d, "c.md"), "Escreva em pt-BR.");
  assert.match(contextoPessoal(join(d, "c.md")), /Preferências pessoais do operador[\s\S]*Escreva em pt-BR\./);
  writeFileSync(join(d, "g.md"), "a".repeat(50));
  const r = contextoPessoal(join(d, "g.md"), 10);
  assert.ok(r.includes("a".repeat(10)) && !r.includes("a".repeat(11)));
  assert.match(r, /cortado: o CLAUDE\.md pessoal passa de 10 caracteres/);
});
