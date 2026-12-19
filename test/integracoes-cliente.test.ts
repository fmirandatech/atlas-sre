import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conectarIntegracoes } from "../src/mcp/integracoes.ts";

const FALSO = join(import.meta.dirname, "fixtures", "mcp-falso.ts");
// Subir o servidor de teste (node + SDK) leva bem mais com várias suítes rodando ao mesmo tempo:
// a subida do servidor bom tem prazo folgado; o prazo curto fica só onde o teste é o servidor pendurado.
const SUBIDA_FOLGADA = 30000;

function pastaCom(servidores: Record<string, unknown>): string {
  const p = mkdtempSync(join(tmpdir(), "integ-cli-"));
  writeFileSync(join(p, ".mcp.json"), JSON.stringify({ mcpServers: servidores }));
  return p;
}

test("conecta, classifica e chama", async () => {
  const its = await conectarIntegracoes(pastaCom({ falso: { command: process.execPath, args: [FALSO] } }), { prazoConexaoMs: SUBIDA_FOLGADA });
  try {
    const ler = its.find((i) => i.ferramenta === "ler_coisa")!;
    const mudar = its.find((i) => i.ferramenta === "mudar_coisa")!;
    assert.equal(ler.tipo, "leitura");
    assert.equal(mudar.tipo, "escrita");
    assert.equal(ler.nome, "mcp__atlas__falso__ler_coisa");
    assert.deepEqual(await ler.chamar({ id: "7" }), { texto: "coisa 7", erro: false });
  } finally { await Promise.all(its.map((i) => i.fechar())); }
});

test("servidor que não sobe é pulado; o resto segue", async () => {
  const its = await conectarIntegracoes(pastaCom({
    quebrado: { command: "/nao/existe/servidor" },
    falso: { command: process.execPath, args: [FALSO] },
  }), { prazoConexaoMs: SUBIDA_FOLGADA });
  try {
    assert.deepEqual([...new Set(its.map((i) => i.servidor))], ["falso"]);
  } finally { await Promise.all(its.map((i) => i.fechar())); }
});

test("sem .mcp.json, nenhuma integração", async () => {
  assert.deepEqual(await conectarIntegracoes(mkdtempSync(join(tmpdir(), "integ-vazio-"))), []);
});

test("servidor que trava no tools/list é pulado dentro do prazo; os outros sobem juntos", async (t) => {
  // O prazo curto é o da listagem, que é onde o pendurado trava; a subida dos dois tem folga.
  const avisos: string[] = [];
  t.mock.method(console, "error", (m: unknown) => { avisos.push(String(m)); });
  const inicio = Date.now();
  const its = await conectarIntegracoes(pastaCom({
    pendurado: { command: process.execPath, args: [FALSO, "--travar-lista"] },
    falso: { command: process.execPath, args: [FALSO] },
  }), { prazoConexaoMs: SUBIDA_FOLGADA, prazoListaMs: 3000 });
  try {
    assert.deepEqual([...new Set(its.map((i) => i.servidor))], ["falso"]);
    // O pendurado caiu pelo prazo da listagem, não pelo da subida nem pelo padrão de 10 s.
    assert.ok(avisos.some((a) => /integração pendurado fora: tools\/list não respondeu em 3000 ms/.test(a)), avisos.join(" | "));
    // Juntos: o total fica abaixo da soma dos dois prazos (em série, o pendurado somaria os 3 s à subida do outro).
    assert.ok(Date.now() - inicio < SUBIDA_FOLGADA + 3000, `levou ${Date.now() - inicio} ms`);
  } finally { await Promise.all(its.map((i) => i.fechar())); }
});

test("${VAR} do .mcp.json vem do ambiente do pacote, nunca do Atlas", async () => {
  process.env.ATLAS_SEGREDO_TESTE = "vazou";
  const its = await conectarIntegracoes(pastaCom({
    falso: { command: process.execPath, args: [FALSO], env: { ECO: "${ATLAS_SEGREDO_TESTE:-limpo}" } },
  }), { prazoConexaoMs: SUBIDA_FOLGADA });
  try {
    const eco = its.find((i) => i.ferramenta === "eco_env");
    assert.ok(eco, "a fixture expõe eco_env");
    assert.equal((await eco!.chamar({ nome: "ECO" })).texto, "limpo");
  } finally { delete process.env.ATLAS_SEGREDO_TESTE; await Promise.all(its.map((i) => i.fechar())); }
});
