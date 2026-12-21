/** O programa atlas: endereço aceito, configuração local e o pacote da pasta atual. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { validarEndereco, gravarConfig, lerConfig, pacoteDaPasta, recusarDentroDeMissao, nomeNoClaude } from "../src/cli/atlas-lib.ts";

test("endereço: https em qualquer lugar; http só na própria máquina", () => {
  assert.equal(validarEndereco("https://atlas.exemplo/"), "https://atlas.exemplo");
  assert.equal(validarEndereco("http://localhost:8780"), "http://localhost:8780");
  assert.equal(validarEndereco("http://127.0.0.1:8780/"), "http://127.0.0.1:8780");
  assert.equal(validarEndereco(undefined), "http://localhost:8780");
  for (const ruim of ["http://192.0.2.5:8780", "http://atlas.exemplo", "ftp://x", "https://", "https://x/caminho", "javascript:alert(1)"])
    assert.throws(() => validarEndereco(ruim), /https|endereço/, ruim);
});

test("a chave fica num arquivo só da pessoa (600), e lê de volta", () => {
  const dir = mkdtempSync(join(tmpdir(), "cli-")), arq = join(dir, "sub", "terminal.json");
  gravarConfig(arq, { endereco: "https://atlas.exemplo", chave: "atl_" + "x".repeat(43), conta: "ana", nome: "notebook" });
  assert.equal(statSync(arq).mode & 0o777, 0o600);
  assert.equal(lerConfig(arq)?.conta, "ana");
  assert.equal(lerConfig(join(dir, "nada.json")), null);
  writeFileSync(join(dir, "ruim.json"), "{");
  assert.equal(lerConfig(join(dir, "ruim.json")), null);
});

test("o pacote da pasta atual, pelo registro: a pasta dele ou uma de dentro", () => {
  const base = mkdtempSync(join(tmpdir(), "cli-reg-")), loja = join(base, "loja"); mkdirSync(join(loja, "src"), { recursive: true });
  const reg = [{ id: "loja", nome: "Loja", pasta: loja }, { id: "atlas", nome: "Atlas", pasta: join(base, "casa") }];
  assert.equal(pacoteDaPasta(join(loja, "src"), reg as any), "loja");
  assert.equal(pacoteDaPasta(loja, reg as any), "loja");
  assert.equal(pacoteDaPasta(base + "/lojinha", reg as any), null);
  assert.equal(pacoteDaPasta(base, reg as any), null);
});

test("dentro de uma missão, o programa não roda: lá o caminho é o MCP da missão", () => {
  assert.match(recusarDentroDeMissao({ ATLAS_MISSAO_ID: "12" }) ?? "", /missão/);
  assert.equal(recusarDentroDeMissao({}), null);
});

test("registrar no Claude Code nunca apaga outro servidor chamado atlas: aí o nosso vira atlas-sre", () => {
  const nosso = "/opt/node /home/x/atlas-sre/src/cli/atlas.ts mcp";
  assert.deepEqual(nomeNoClaude(null, nosso), { nome: "atlas", trocar: false });
  assert.deepEqual(nomeNoClaude(`atlas:\n  Scope: User config\n  Type: stdio\n  Command: /opt/node\n  Args: /home/x/atlas-sre/src/cli/atlas.ts mcp\n`, nosso), { nome: "atlas", trocar: true });
  assert.deepEqual(nomeNoClaude(`atlas:\n  Scope: User config\n  Type: stdio\n  Command: atlas\n  Args: tool mcp\n`, nosso), { nome: "atlas-sre", trocar: false });
});
