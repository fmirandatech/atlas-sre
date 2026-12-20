import { test } from "node:test";
import assert from "node:assert/strict";
import { opcoesDaMissao, motorClaude } from "../src/core/motores/claude.ts";
import { pastaDaMissao } from "../src/core/motores/ambiente.ts";

const o: any = { missaoId: 7, sistema: "Você é o Atlas.", pedido: "x", modelo: "m", ferramentasMcp: [], tetoUsd: 1, maxTurnos: 3, emitir: () => {} };
const ctx = { pasta: "/w/cliente-a", ambiente: { PATH: "/usr/bin", HOME: "/h", ATLAS_MISSAO_ID: "7" }, pessoal: "\n\n## Preferências pessoais do operador (CLAUDE.md global)\nEscreva em pt-BR." };

test("a missão roda na pasta do pacote como no terminal: nativas ligadas, regras do usuário e da pasta", () => {
  const op: any = opcoesDaMissao(o, ctx);
  assert.equal(op.cwd, "/w/cliente-a");
  assert.deepEqual(op.settingSources, ["user", "project", "local"]);
  assert.equal(op.strictMcpConfig, true);
  assert.equal(op.skills, "all");
  assert.equal(op.tools, undefined);
  for (const n of ["Bash", "Read", "Edit", "Write", "Grep", "Glob"]) assert.ok(!op.disallowedTools.includes(n), n);
  for (const n of ["ScheduleWakeup", "AskUserQuestion", "ExitPlanMode"]) assert.ok(op.disallowedTools.includes(n), n);
  assert.equal(op.permissionMode, "default");
  assert.deepEqual(Object.keys(op.mcpServers), ["atlas"]);
});

test("modo da missão: livre usa bypass com a confirmação do SDK; leitura planeja", () => {
  assert.equal((opcoesDaMissao({ ...o, modo: "bypassPermissions" }, ctx) as any).allowDangerouslySkipPermissions, true);
  assert.equal((opcoesDaMissao({ ...o, modo: "plan" }, ctx) as any).permissionMode, "plan");
  assert.equal((opcoesDaMissao(o, ctx) as any).allowDangerouslySkipPermissions, undefined);
});

test("os MCPs do .mcp.json da pasta entram com o do Atlas", () => {
  const op: any = opcoesDaMissao(o, { ...ctx, mcpDoProjeto: { banco: { type: "stdio", command: "x" } } });
  assert.deepEqual(Object.keys(op.mcpServers).sort(), ["atlas", "banco"]);
});

test("canUseTool: atlas passa; o resto vai ao operador; 'sempre' devolve as regras para settings.local", async () => {
  const pedidos: any[] = [];
  const op: any = opcoesDaMissao({ ...o, pedirPermissao: async (p: any) => { pedidos.push(p); return p.nome === "Bash" ? { decisao: "sempre" } : { decisao: "negar", motivo: "não" }; } }, ctx);
  assert.equal((await op.canUseTool("mcp__atlas__inventario", { a: 1 }, {})).behavior, "allow");
  const sug = [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "pnpm test:*" }], behavior: "allow", destination: "session" }];
  const r = await op.canUseTool("Bash", { command: "pnpm test" }, { suggestions: sug, title: "Claude quer rodar pnpm test" });
  assert.equal(r.behavior, "allow");
  assert.deepEqual(r.updatedPermissions, [{ ...sug[0], destination: "localSettings" }]);
  assert.equal(pedidos[0].titulo, "Claude quer rodar pnpm test");
  const n = await op.canUseTool("Write", { file_path: "/w/cliente-a/x", content: "y" }, {});
  assert.equal(n.behavior, "deny"); assert.match(n.message, /não/);
});

test("o ambiente da IA é o recebido, sem token de assinatura", () => {
  const op: any = opcoesDaMissao(o, ctx);
  assert.deepEqual(op.env, ctx.ambiente);
  assert.equal("CLAUDE_CODE_OAUTH_TOKEN" in op.env, false);
});

test("as preferências pessoais vão no fim do prompt de sistema", () => {
  const op: any = opcoesDaMissao(o, ctx);
  assert.ok(op.systemPrompt.append.startsWith("Você é o Atlas.") && op.systemPrompt.append.endsWith("Escreva em pt-BR."));
});

test("retomar abre na pasta do pacote", () => {
  assert.ok(motorClaude.comandoTerminal!("s1").startsWith(`cd '${pastaDaMissao()}' && `));
  assert.equal(motorClaude.herdr!.cwd, pastaDaMissao());
});

test("as integrações do pacote passam pelo MCP do Atlas (mcp__atlas__*), já liberado", () => {
  const op: any = opcoesDaMissao({ ...o, ferramentasMcp: ["mcp__grafana-x__query"] }, ctx);
  assert.deepEqual(op.allowedTools, ["mcp__atlas__*"]);
  assert.ok(!("mcp__grafana-x__query" in op.mcpServers));
});


test("MCPs desligados no pacote: viram recusa pelo prefixo; os do projeto nem entram; o do Atlas não se desliga", () => {
  const o2: any = { missaoId: 7, sistema: "s", pedido: "p", modelo: "m", ferramentasMcp: [] };
  const op: any = opcoesDaMissao(o2, { ...ctx, mcpDoProjeto: { banco: { command: "x" }, docs: { command: "y" } }, mcpDesligados: ["claude.ai Gmail", "banco", "atlas"] });
  assert.ok(op.disallowedTools.includes("mcp__claude_ai_Gmail"));
  assert.ok(op.disallowedTools.includes("mcp__banco"));
  assert.ok(!op.disallowedTools.includes("mcp__atlas"));
  assert.deepEqual(Object.keys(op.mcpServers).sort(), ["atlas", "docs"]);
});

test("MCPs liberados do usuário entram na missão; desligar ainda vale sobre eles", () => {
  const o3: any = { missaoId: 7, sistema: "s", pedido: "p", modelo: "m", ferramentasMcp: [] };
  const op: any = opcoesDaMissao(o3, { ...ctx, mcpDoProjeto: { db: { command: "x" } }, mcpLiberados: { grafana: { command: "g" }, gitlab: { url: "https://b" } }, mcpDesligados: ["gitlab"] });
  assert.deepEqual(Object.keys(op.mcpServers).sort(), ["atlas", "db", "grafana"]);
  assert.equal(op.strictMcpConfig, true);
});

test("permitir sempre: só a regra do pedido é gravada; o resto vale na missão, e aceitar edições não vem de carona num comando", async () => {
  // O que o Claude Code sugere para um "touch x": a regra, mais a pasta e o modo, estes só para a sessão.
  const sug = [
    { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "touch x" }], behavior: "allow", destination: "localSettings" },
    { type: "addDirectories", directories: ["/w/copia"], destination: "session" },
    { type: "setMode", mode: "acceptEdits", destination: "session" },
  ];
  const vistos: any[] = [];
  const com = (extra: any) => opcoesDaMissao({ ...o, podeAceitarEdicoes: true, ...extra, pedirPermissao: async (p: any) => { vistos.push(p.sugestoes); return { decisao: "sempre" }; } }, ctx) as any;
  const r = await com({}).canUseTool("Bash", { command: "touch x" }, { suggestions: sug });
  assert.deepEqual(r.updatedPermissions.map((s: any) => [s.type, s.destination]), [["addRules", "localSettings"], ["addDirectories", "session"]]);
  assert.deepEqual(vistos[0], r.updatedPermissions, "o cartão mostra exatamente o que será aplicado");
  const e = await com({}).canUseTool("Edit", { file_path: "/w/a" }, { suggestions: [sug[2]] });
  assert.deepEqual(e.updatedPermissions, [{ type: "setMode", mode: "acceptEdits", destination: "session" }]);
});

test("agente com teto abaixo de aceitar edições: a sugestão nem aparece no cartão", async () => {
  const vistos: any[] = [];
  const op: any = opcoesDaMissao({ ...o, podeAceitarEdicoes: false, pedirPermissao: async (p: any) => { vistos.push(p.sugestoes); return { decisao: "sempre" }; } }, ctx);
  const r = await op.canUseTool("Edit", { file_path: "/w/a" }, { suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] });
  assert.deepEqual(vistos, [[]]);
  assert.equal(r.updatedPermissions, undefined);
});

test("caminho bloqueado: só vai ao cartão como 'fora da pasta' quando está mesmo fora", async () => {
  const vistos: any[] = [];
  const op: any = opcoesDaMissao({ ...o, pedirPermissao: async (p: any) => { vistos.push(p.caminhoBloqueado); return { decisao: "negar" }; } }, ctx);
  for (const c of ["/w/cliente-a/x.txt", "/w/cliente-a", "/w/cliente-ab/x", "/etc/hosts", "/w/cliente-a/../b", undefined]) await op.canUseTool("Bash", { command: "x" }, { blockedPath: c });
  assert.deepEqual(vistos, [null, null, "/w/cliente-ab/x", "/etc/hosts", "/w/cliente-a/../b", null]);
});
