import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bolaDoMr, chavesJira, montarFrentes, cobrancas, lerSessoes } from "../src/core/frentes/coletar.ts";
import { opcoesDaSintese } from "../src/core/frentes/sintese.ts";
import { lerMapaFrentes } from "../src/core/briefing/mapa.ts";
import { pastaComBriefing } from "./fixtures/mapa-briefing.ts";

const EU = "Ana Operadora";
const P = ["PROJ", "OPS"];

test("bola do MR (porte do legado)", () => {
  const base = { papel: "autor", reviewers: ["rui", "ana.gl"], approved: false, has_conflicts: false, pipeline_status: "success", last_note_autor: null, updated_at: "2026-12-01T00:00:00Z", action_name: null };
  assert.deepEqual([bolaDoMr(base, EU, ["ana.gl"]).com, bolaDoMr(base, EU, ["ana.gl"]).quem], ["outro", "rui"]);
  assert.equal(bolaDoMr({ ...base, has_conflicts: true }, EU, ["ana.gl"]).com, "comigo");
  assert.equal(bolaDoMr({ ...base, pipeline_status: "failed" }, EU, ["ana.gl"]).com, "comigo");
  assert.equal(bolaDoMr({ ...base, papel: "reviewer" }, EU, ["ana.gl"]).motivo, "pediram meu review");
  assert.equal(bolaDoMr({ ...base, reviewers: [] }, EU, ["ana.gl"]).com, "comigo");
  assert.equal(bolaDoMr({ ...base, draft: true }, EU, ["ana.gl"]).motivo, "MR meu em rascunho");
});

test("chaves pelos prefixos do pacote", () => {
  assert.deepEqual(chavesJira("feat: OPS-12 runners e proj-34", P), ["OPS-12", "PROJ-34"]);
  assert.deepEqual(chavesJira("OUTRO-1", P), []);
});

const item = (ref: string, tipo: "jira" | "mr", com: "comigo" | "outro", dias: number, extra: any = {}) =>
  ({ tipo, ref, titulo: extra.titulo ?? ref, url: "", status: "", bola: { com, quem: com === "outro" ? "Rui" : null, motivo: extra.motivo ?? "x", desde: "2026-12-01T00:00:00Z" }, dias, detalhe: extra.detalhe ?? {} }) as any;

test("frentes juntam chamado, MR e sessão pela chave; MR quebrado puxa a bola; cobrança pelo mínimo de dias", () => {
  const fs = montarFrentes(
    [item("PROJ-1", "jira", "outro", 5)],
    [item("g/r!2", "mr", "comigo", 1, { titulo: "PROJ-1 ajuste", motivo: "MR com conflito" }), item("g/r!3", "mr", "outro", 4, { titulo: "solto" })],
    [{ arquivo: "s.md", titulo: "sessão PROJ-1", inicio: "2026-12-02 10:00", chamados: ["PROJ-1"], pendente: null, retomar: null }], P);
  const f1 = fs.find((f) => f.id === "PROJ-1")!;
  assert.equal(f1.mrs.length, 1);
  assert.equal(f1.sessoes.length, 1);
  assert.equal(f1.bola.com, "comigo");
  assert.deepEqual(cobrancas(fs, 3).map((c) => c.ref), ["PROJ-1", "g/r!3"]);
  assert.deepEqual(cobrancas(fs, 5).map((c) => c.ref), ["PROJ-1"]);
});

test("sessões do diário: título, chamados e pendência", () => {
  const d = mkdtempSync(join(tmpdir(), "sess-"));
  writeFileSync(join(d, "a.md"), "---\ntitulo: Olhar PROJ-9\ninicio: 2026-12-10 10:00\nchamados: [OPS-2]\n---\n## Resumo\nPendente: falar com o Rui\n");
  const s = lerSessoes(d, P, 99999);
  assert.deepEqual(s[0].chamados.sort(), ["OPS-2", "PROJ-9"]);
  assert.equal(s[0].pendente, "falar com o Rui");
});

test("ambiente da síntese: limpo e só leitura; contexto do arquivo do pacote", () => {
  process.env.ATLAS_DB_PASSWORD = "senha"; process.env.CLAUDE_CODE_OAUTH_TOKEN = "tok";
  try {
    const p = pastaComBriefing();
    const o: any = opcoesDaSintese({ m: lerMapaFrentes(p)!, pasta: p, servidor: {}, schema: {} });
    assert.equal(o.env.ATLAS_DB_PASSWORD, undefined);
    assert.equal(o.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    assert.deepEqual(o.settingSources, []);
    assert.deepEqual(o.tools, [], "nenhuma ferramenta nativa (Read/Glob/Grep/Task)");
    assert.equal(o.permissionMode, "dontAsk");
    assert.equal(o.systemPrompt.append, "Organize as frentes da Ana.");
    assert.equal(o.model, "modelo-f");
  } finally { delete process.env.ATLAS_DB_PASSWORD; delete process.env.CLAUDE_CODE_OAUTH_TOKEN; }
});
