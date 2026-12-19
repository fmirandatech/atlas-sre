/** Registro de agentes: papéis do .claude/agents, perfis e ferramentas que passam. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { lerPapel, perfilDoModelo, carregarAgentes } from "../src/core/agentes.ts";

test("papel: frontmatter vira agente; só ferramentas MCP passam, nativas ficam listadas como ignoradas", () => {
  const a = lerPapel("telemetria", "---\nname: telemetria\ndescription: mede\ntools: Read, Bash, mcp__grafana__query_prometheus\nmodel: sonnet\n---\nVocê mede.")!;
  assert.equal(a.perfil, "forte");
  assert.deepEqual(a.ferramentasMcp, ["mcp__grafana__query_prometheus"]);
  assert.deepEqual(a.nativasIgnoradas, ["Read", "Bash"]);
  assert.equal(a.sistema, "Você mede.");
});

test("modelo vira perfil independente de provedor", () => {
  assert.equal(perfilDoModelo("haiku"), "rapido");
  assert.equal(perfilDoModelo("claude-opus-5"), "maximo");
  assert.equal(perfilDoModelo(undefined), "forte");
});

test("arquivo sem frontmatter é ignorado", () => {
  assert.equal(lerPapel("x", "sem cabeçalho"), null);
});

test("sem pacote: só o Atlas geral", () => {
  const ags = carregarAgentes();
  assert.deepEqual(ags.map((a) => a.id), ["atlas"]);
  assert.match(ags[0].sistema, /o operador aprova/);
});

