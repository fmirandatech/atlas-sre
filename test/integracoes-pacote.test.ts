import { test } from "node:test";
import assert from "node:assert/strict";
import { estadoDoMcp, prefixoDoMcp, origemDoMcp, hostDe, candidatosDoBoard, boardEfetivo, estadoDoCli } from "../src/core/integracoes.ts";

test("estadoDoMcp: o estado do init no vocabulário do Atlas", () => {
  assert.deepEqual(["connected", "needs-auth", "failed", "pending", "disabled", "outro"].map(estadoDoMcp), ["conectado", "precisa de login", "falhou", "conectando", "desativado no Claude Code", "não verificado"]);
});

test("prefixoDoMcp: o nome normalizado como o harness dá às ferramentas", () => {
  assert.equal(prefixoDoMcp("claude.ai Gmail"), "mcp__claude_ai_Gmail");
  assert.equal(prefixoDoMcp("plugin:playwright:playwright"), "mcp__plugin_playwright_playwright");
  assert.equal(prefixoDoMcp("aws-mcp"), "mcp__aws-mcp");
});

test("origemDoMcp e hostDe: claude.ai, plugin, projeto, local, usuário; host sem caminho; stdio pelo comando", () => {
  const f = { projeto: ["banco"], local: ["dns"], usuario: ["jira"] };
  assert.equal(origemDoMcp("claude.ai Gmail", f), "claude.ai");
  assert.equal(origemDoMcp("plugin:x:y", f), "plugin");
  assert.equal(origemDoMcp("banco", f), "projeto");
  assert.equal(origemDoMcp("dns", f), "local");
  assert.equal(origemDoMcp("jira", f), "usuário");
  assert.equal(origemDoMcp("outro", f), "desconhecida");
  assert.equal(hostDe("https://u:p@gmailmcp.exemplo.com/mcp?token=x"), "gmailmcp.exemplo.com");
  assert.equal(hostDe("uvx mcp-atlassian --x"), "uvx");
});

test("board: candidatos e o que vale sem escolha", () => {
  assert.deepEqual(candidatosDoBoard({ provedor: "gitlab", temChamados: false, mcps: ["claude.ai Gmail", "Atlassian Jira"] }), ["gitlab", "jira", "nenhum"]);
  assert.deepEqual(candidatosDoBoard({ provedor: null, temChamados: true, mcps: ["linear"] }), ["jira", "linear", "nenhum"]);
  assert.equal(boardEfetivo(null, { provedor: "github", temChamados: true }), "github");
  assert.equal(boardEfetivo(null, { provedor: null, temChamados: true }), "jira");
  assert.equal(boardEfetivo(null, { provedor: null, temChamados: false }), "nenhum");
  assert.equal(boardEfetivo("jira", { provedor: "github", temChamados: false }), "jira");
});

test("estadoDoCli: sem o programa é ausente; outro erro é sem login", () => {
  assert.equal(estadoDoCli({ code: "ENOENT" }), "ausente");
  assert.equal(estadoDoCli({ code: 1, stderr: "You are not logged into any GitHub hosts" }), "sem login");
  assert.equal(estadoDoCli(null), "ok");
});

test("pathComShims: acrescenta os shims do mise quando existem, sem repetir", async () => {
  const { pathComShims } = await import("../src/core/integracoes.ts");
  assert.equal(pathComShims("/usr/bin", "/h", () => true), "/usr/bin:/h/.local/share/mise/shims");
  assert.equal(pathComShims("/usr/bin:/h/.local/share/mise/shims", "/h", () => true), "/usr/bin:/h/.local/share/mise/shims");
  assert.equal(pathComShims("/usr/bin", "/h", () => false), "/usr/bin");
});

test("recursosDasEstacoes: frota, alertas, executor e esteira só com fonte", async () => {
  const { recursosDasEstacoes } = await import("../src/core/integracoes.ts");
  assert.deepEqual(recursosDasEstacoes({ estacoes: 0, acoes: 0, acoesExternas: false, recursos: [], repositorio: null }), []);
  assert.deepEqual(recursosDasEstacoes({ estacoes: 3, acoes: 0, acoesExternas: true, recursos: ["grafana"], repositorio: { provedor: "gitlab" } }).sort(), ["alertas", "esteira", "executor", "frota"]);
  assert.deepEqual(recursosDasEstacoes({ estacoes: 0, acoes: 2, acoesExternas: false, recursos: ["casos"], repositorio: null }).sort(), ["alertas", "executor"]);
});

test("revisão: o alvo de um MCP nunca leva usuário, senha, query ou argumentos", async () => {
  const { hostDe, alvoDoComando } = await import("../src/core/integracoes.ts");
  assert.equal(hostDe("wss://user:tok3n@h.exemplo.com/p?k=SECRET"), "h.exemplo.com");
  assert.equal(hostDe("sse://h2.exemplo.com:8080/x"), "h2.exemplo.com");
  assert.equal(alvoDoComando("sh -c 'API_KEY=abc123 node srv'"), "sh");
  assert.equal(alvoDoComando("/usr/local/bin/node /srv/x.js --token=abc"), "node");
});

test("revisão: gh que não responde no prazo não é 'sem login'", () => {
  assert.equal(estadoDoCli({ killed: true, code: null }), "não respondeu");
  assert.equal(estadoDoCli({ code: "ETIMEDOUT" }), "não respondeu");
});

test("configsDoUsuario: os MCPs do usuário e os locais da pasta, com a config; local vence", async () => {
  const { configsDoUsuario } = await import("../src/core/integracoes.ts");
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const home = mkdtempSync(join(tmpdir(), "h-"));
  writeFileSync(join(home, ".claude.json"), JSON.stringify({ mcpServers: { grafana: { command: "g" }, gitlab: { url: "https://a" } }, projects: { "/w/p": { mcpServers: { gitlab: { url: "https://b" } } } } }));
  assert.deepEqual(configsDoUsuario("/w/p", home), { grafana: { command: "g" }, gitlab: { url: "https://b" } });
  assert.deepEqual(configsDoUsuario("/w/p", mkdtempSync(join(tmpdir(), "h-"))), {});
});

test("redigirErro: tira usuário e senha de url, valores de query e corta em 200", async () => {
  const { redigirErro } = await import("../src/core/integracoes.ts");
  assert.equal(redigirErro("falhou em https://ana:segredo@h.exemplo.com/x?token=abc&b=2 agora"), "falhou em https://h.exemplo.com/x?token=…&b=… agora");
  assert.equal(redigirErro("x".repeat(300)).length, 200);
  assert.equal(redigirErro(undefined), "");
});

test("verificação em curso: a rota responde na hora com a lista dos arquivos, como conectando", async () => {
  const { listaProvisoria } = await import("../src/core/integracoes.ts");
  assert.deepEqual(listaProvisoria(["db", "grafana"]), { verificado: false, verificando: true, itens: [{ nome: "db", estado: "conectando" }, { nome: "grafana", estado: "conectando" }] });
});

test("sessaoDoLogin: abre o claude na pasta do pacote, com aspas seguras", async () => {
  const { sessaoDoLogin } = await import("../src/core/integracoes.ts");
  assert.deepEqual(sessaoDoLogin("/w/casa"), { cmd: "cd '/w/casa' && claude '/mcp'", cwd: "/w/casa", titulo: "login dos MCPs · casa", sessao: "", argv: ["claude", "/mcp"] });
  assert.equal(sessaoDoLogin("/w/it's").cmd, "cd '/w/it'\\''s' && claude '/mcp'");
});

test("escolherAssumir: o terminal do pacote vence; sem ele, o geral; sem nenhum, copiar", async () => {
  const { escolherAssumir } = await import("../src/core/assumir.ts");
  assert.equal(escolherAssumir({ modo: "tmux" }, { modo: "herdr" }).modo, "tmux");
  assert.equal(escolherAssumir(undefined, { modo: "herdr" }).modo, "herdr");
  assert.equal(escolherAssumir(undefined, undefined).modo, "copiar");
});

test("estadoFinalDoMcp: ainda conectando depois do prazo vira 'não respondeu em 15 s'", async () => {
  const { estadoFinalDoMcp } = await import("../src/core/integracoes.ts");
  assert.equal(estadoFinalDoMcp("pending"), "não respondeu em 15 s");
  assert.equal(estadoFinalDoMcp("connected"), "conectado");
});

test("revisão: com uma verificação em curso, o resultado antigo do cache não serve", async () => {
  const { usarCacheDeMcps } = await import("../src/core/integracoes.ts");
  assert.equal(usarCacheDeMcps({ atualizar: false, emCurso: false, temCache: true }), true);
  assert.equal(usarCacheDeMcps({ atualizar: false, emCurso: true, temCache: true }), false);
  assert.equal(usarCacheDeMcps({ atualizar: true, emCurso: false, temCache: true }), false);
  assert.equal(usarCacheDeMcps({ atualizar: false, emCurso: false, temCache: false }), false);
});

test("comNovaTentativa: com falha ou login pendente, tenta uma vez de novo; sem, não repete", async () => {
  const { comNovaTentativa } = await import("../src/core/integracoes.ts");
  let n = 0;
  const r1 = await comNovaTentativa(async () => (++n === 1 ? [{ nome: "aws", estado: "falhou" as const }] : [{ nome: "aws", estado: "conectado" as const }]));
  assert.equal(n, 2); assert.equal(r1[0].estado, "conectado");
  n = 0;
  await comNovaTentativa(async () => { n++; return [{ nome: "db", estado: "conectado" as const }]; });
  assert.equal(n, 1);
  n = 0;
  const r3 = await comNovaTentativa(async () => { if (++n === 2) throw new Error("x"); return [{ nome: "s", estado: "precisa de login" as const }]; });
  assert.equal(n, 2); assert.equal(r3[0].estado, "precisa de login");
});
