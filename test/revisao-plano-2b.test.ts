import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ambienteLimpo, envDoMise, contextoPessoal } from "../src/core/motores/ambiente.ts";
import { opcoesDaMissao, servidorAtlasMcp, motorClaude } from "../src/core/motores/claude.ts";

test("o MCP do Atlas não leva o ambiente do Atlas na linha de comando da CLI", () => {
  process.env.ATLAS_DB_PASSWORD_TESTE = "segredo";
  const s = servidorAtlasMcp(7);
  assert.deepEqual(Object.keys(s.env).sort(), ["ATLAS_MCP_AMBIENTE", "ATLAS_MISSAO_ID"]);
  assert.ok(!JSON.stringify(s).includes("segredo"));
  const arq = s.env.ATLAS_MCP_AMBIENTE;
  assert.equal(statSync(arq).mode & 0o777, 0o600);
  assert.equal(JSON.parse(readFileSync(arq, "utf8")).ATLAS_DB_PASSWORD_TESTE, "segredo");
});

test("nem o pacote faz passar ATLAS_*, o token da assinatura ou NODE_OPTIONS", () => {
  const r = ambienteLimpo({ PATH: "/usr/bin" }, { ATLAS_DB_PASSWORD: "x", CLAUDE_CODE_OAUTH_TOKEN: "t", NODE_OPTIONS: "--require /x", AWS_PROFILE: "p" }, { ATLAS_MISSAO_ID: "1" });
  assert.deepEqual(r, { PATH: "/usr/bin", AWS_PROFILE: "p", ATLAS_MISSAO_ID: "1" });
});

test("proxy e certificados corporativos passam", () => {
  const r = ambienteLimpo({ HTTPS_PROXY: "h", https_proxy: "h2", NO_PROXY: "n", NODE_EXTRA_CA_CERTS: "/ca.pem", SSL_CERT_FILE: "/c" }, {}, {});
  assert.deepEqual(Object.keys(r).sort(), ["HTTPS_PROXY", "NODE_EXTRA_CA_CERTS", "NO_PROXY", "SSL_CERT_FILE", "https_proxy"]);
});

test("o mise do pacote não junta a config da pasta de cima", () => {
  const pai = mkdtempSync(join(tmpdir(), "mise-pai-"));
  const filho = join(pai, "pacote"); mkdirSync(filho);
  writeFileSync(join(pai, ".mise.toml"), '[env]\nDO_PAI = "x"\n');
  writeFileSync(join(filho, ".mise.toml"), '[env]\nDO_PACOTE = "y"\n');
  const antes = process.env.MISE_TRUSTED_CONFIG_PATHS;
  process.env.MISE_TRUSTED_CONFIG_PATHS = `${pai}:${filho}`;
  try {
    const r = envDoMise(filho);
    assert.equal(r.DO_PACOTE, "y");
    assert.equal(r.DO_PAI, undefined);
  } finally { if (antes === undefined) delete process.env.MISE_TRUSTED_CONFIG_PATHS; else process.env.MISE_TRUSTED_CONFIG_PATHS = antes; }
});

test("CLAUDE.md pessoal ilegível não derruba a missão", () => {
  const d = mkdtempSync(join(tmpdir(), "pessoal-dir-"));
  assert.equal(contextoPessoal(d), "");
});

test("o comando de retomar põe a pasta entre aspas", () => {
  assert.match(motorClaude.comandoTerminal!("s1"), /^cd '.*' && claude --resume s1$/);
});

test("as opções não carregam o ambiente do Atlas", () => {
  const op = opcoesDaMissao({ missaoId: 1, sistema: "", pedido: "", modelo: "m", ferramentasMcp: [], tetoUsd: 1, maxTurnos: 1, emitir: () => {} } as any, { pasta: "/p", ambiente: { PATH: "/b" }, pessoal: "" });
  assert.ok(!JSON.stringify(op).includes("segredo"));
});
