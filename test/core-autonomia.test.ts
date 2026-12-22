/** Autonomia: fase de plano, modos retirados, modelo e raciocínio. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { podeEscrever, normalizarAutonomia, extrairPlano, AUTONOMIAS, validarPerfil, validarEsforco } from "../src/core/autonomia.ts";

test("escrita: leitura nunca; plano só na execução; propoe e auto sim; valor antigo vira propoe", () => {
  assert.equal(podeEscrever("leitura", null), false);
  assert.equal(podeEscrever("plano", "plano"), false);
  assert.equal(podeEscrever("plano", "plano-pronto"), false);
  assert.equal(podeEscrever("plano", "execucao"), true);
  assert.equal(podeEscrever("propoe", null), true);
  assert.equal(podeEscrever("propoe", "plano"), false);
  assert.equal(podeEscrever("auto-nao-prod", null), true);
  for (const m of ["executa-nao-prod", "auto-nao-prod"]) { assert.equal(normalizarAutonomia(m), "propoe"); assert.ok(!(m in AUTONOMIAS)); }
  assert.equal(normalizarAutonomia("toString"), "leitura");
  assert.equal(normalizarAutonomia("qualquer"), "leitura");
  for (const m of ["aceita-edicoes", "auto", "livre"]) assert.equal(normalizarAutonomia(m), m);
  assert.equal(podeEscrever("livre", null), true);
});

test("extrai a seção Plano", () => {
  assert.equal(extrairPlano("intro\n## Plano\n1. a\n2. b\n## Riscos e o que fica de fora\nx"), "1. a\n2. b");
  assert.equal(extrairPlano("## plano\n1. só isso"), "1. só isso");
  assert.equal(extrairPlano("sem seção"), "sem seção");
});

test("a retired mode as an agent's ceiling still limits: it becomes 'propoe', never no ceiling", async () => {
  const { lerPapel } = await import("../src/core/agentes.ts");
  const { limitarAutonomia } = await import("../src/core/tripulacao.ts");
  for (const m of ["auto-nao-prod", "executa-nao-prod"]) {
    assert.equal(lerPapel("x", `---\nname: X\nautonomia_max: ${m}\n---\noi`)?.autonomiaMax, "propoe");
    assert.equal(limitarAutonomia("livre", m), "propoe");
    assert.equal(limitarAutonomia(m, undefined), "propoe");
    assert.equal(limitarAutonomia(m, "leitura"), "leitura");
  }
});

test("infrastructure tools have no path that approves without a person", async () => {
  const { readFileSync } = await import("node:fs");
  const mcp = readFileSync(new URL("../src/mcp/atlas-mcp.ts", import.meta.url), "utf8");
  // The Atlas MCP only creates approvals through aguardarDecisao, which always starts them as pending.
  assert.doesNotMatch(mcp, /INSERT INTO atlas\.aprovacoes/);
  const { rotasDoNucleo } = await import("../src/core/config-nucleo.ts");
  assert.ok(!Object.keys(rotasDoNucleo(() => ({}) as any)).some((r) => r.includes("/config/automatico")));
});

test("modelo e raciocínio", () => {
  assert.equal(validarPerfil("rapido"), "rapido");
  assert.equal(validarPerfil(""), null);
  assert.throws(() => validarPerfil("turbo"));
  assert.equal(validarEsforco("max"), "max");
  assert.throws(() => validarEsforco("xx"));
});
