import { test } from "node:test";
import assert from "node:assert/strict";
import { opcoesDoBriefing, textosDoBriefing } from "../src/core/briefing/agente.ts";
import { lerMapaBriefing } from "../src/core/briefing/mapa.ts";
import { pastaComBriefing } from "./fixtures/mapa-briefing.ts";

test("ambiente da IA do briefing: limpo, sem ATLAS_*, sem token, sem o process.env inteiro; só leitura", () => {
  process.env.ATLAS_DB_PASSWORD = "senha-do-banco";
  process.env.CLAUDE_CODE_OAUTH_TOKEN = "tok-assinatura";
  process.env.QUALQUER_COISA = "x";
  try {
    const p = pastaComBriefing();
    const o: any = opcoesDoBriefing({ m: lerMapaBriefing(p)!, pasta: p, kind: "weekly", sistema: "S", servidor: {}, schema: {} });
    assert.equal(o.env.ATLAS_DB_PASSWORD, undefined);
    assert.equal(o.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    assert.equal(o.env.QUALQUER_COISA, undefined);
    assert.equal(o.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, "1");
    assert.deepEqual(o.settingSources, []);
    assert.deepEqual(o.tools, [], "nenhuma ferramenta nativa (Read/Glob/Grep/Task)");
    assert.equal(o.strictMcpConfig, true);
    assert.equal(o.permissionMode, "dontAsk");
    assert.deepEqual(o.allowedTools, ["mcp__bomdia__*"]);
    assert.equal(o.model, "modelo-s");
    assert.equal(o.maxBudgetUsd, 4);
  } finally { delete process.env.ATLAS_DB_PASSWORD; delete process.env.CLAUDE_CODE_OAUTH_TOKEN; delete process.env.QUALQUER_COISA; }
});

test("contexto e pedidos vêm dos arquivos do pacote", () => {
  const p = pastaComBriefing();
  const m = lerMapaBriefing(p)!;
  assert.deepEqual(textosDoBriefing(m, p, "daily", "DOSSIE"), { sistema: "Você é o copiloto da Ana.", pedido: "Briefing do dia.\n\nDOSSIE" });
  assert.equal(textosDoBriefing(m, p, "weekly", "D", { de: "2026-12-14", ate: "2026-12-18" }).pedido, "Semana de 2026-12-14 a 2026-12-18.\n\nD");
});
