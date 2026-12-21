#!/usr/bin/env node
/**
 * atlas: o Atlas no terminal. Uma LLM no terminal (Claude Code, Herdr e outras CLIs com MCP por stdio) opera o Atlas
 * com os acessos da conta da pessoa. Tudo o que muda alguma coisa vira um cartão no Atlas, que só uma pessoa aprova.
 *
 *   atlas conectar [endereço]   conecta este terminal à sua conta (padrão: http://localhost:8780)
 *   atlas estado                com que conta e em que Atlas este terminal está conectado
 *   atlas desconectar           desconecta este terminal (a chave deixa de valer)
 *   atlas mcp                   o servidor MCP (stdio) que a CLI de IA chama; não é para rodar à mão
 */
import { execFileSync, spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { rmSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { caminhoDaConfig, gravarConfig, lerConfig, nomeNoClaude, pacoteDaPasta, recusarDentroDeMissao, validarEndereco, type ConfigTerminal } from "./atlas-lib.ts";

const ARQ = caminhoDaConfig();
const sair = (msg: string, codigo = 1): never => { (codigo ? console.error : console.log)(msg); process.exit(codigo); };

async function chamar(c: Pick<ConfigTerminal, "endereco"> & { chave?: string }, metodo: "GET" | "POST", rota: string, corpo?: unknown): Promise<{ status: number; corpo: any }> {
  try {
    const r = await fetch(c.endereco + rota, { method: metodo, signal: AbortSignal.timeout(30_000),
      headers: { ...(corpo !== undefined ? { "content-type": "application/json" } : {}), ...(c.chave ? { authorization: `Bearer ${c.chave}` } : {}) },
      ...(corpo !== undefined ? { body: JSON.stringify(corpo) } : {}) });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  } catch (e: any) {
    return { status: 0, corpo: { erro: `não consegui falar com o Atlas em ${c.endereco} (${e?.cause?.code ?? e?.message ?? e})` } };
  }
}

/** O comando que registra este programa numa CLI de IA: caminhos absolutos, sem depender do PATH. */
const comandoMcp = () => [process.execPath, import.meta.filename, "mcp"];

async function conectar(args: string[]) {
  const endereco = (() => { try { return validarEndereco(args.find((a) => !a.startsWith("--"))); } catch (e: any) { return sair(e.message); } })();
  const antiga = lerConfig(ARQ);
  if (antiga) { await chamar(antiga, "POST", "/entrada/terminal/desconectar", {}); console.log("A conexão anterior deste terminal foi desligada."); }
  const cx = await chamar({ endereco }, "POST", "/entrada/terminal/conexoes", { nome: hostname() });
  if (cx.status !== 200) sair(`Não deu para pedir a conexão: ${cx.corpo?.erro ?? `o Atlas respondeu ${cx.status}`}.`);
  console.log(`\nAbra ${cx.corpo.endereco} (com o login da sua conta) e digite o código:\n\n    ${cx.corpo.codigo}\n\nO código vale 10 minutos. Confira na tela o nome deste terminal (${hostname()}) antes de confirmar.\nEsperando...`);
  const fim = Date.now() + 11 * 60_000;
  while (Date.now() < fim) {
    await new Promise((r) => setTimeout(r, 2000));
    const t = await chamar({ endereco }, "POST", "/entrada/terminal/conexoes/troca", { troca: cx.corpo.troca });
    if (t.status === 202 || t.status === 0) continue;   // 0: a rede piscou; tenta de novo até o prazo
    if (t.status !== 200) sair(`Não conectou: ${t.corpo?.erro ?? `o Atlas respondeu ${t.status}`}.`);
    gravarConfig(ARQ, { endereco, chave: t.corpo.chave, conta: t.corpo.conta, nome: hostname() });
    console.log(`\n✓ Conectado à conta ${t.corpo.conta}. A chave ficou em ${ARQ}, só para o seu usuário.`);
    return registrar(args);
  }
  sair("O código venceu sem confirmação. Rode atlas conectar de novo.");
}

async function registrar(args: string[]) {
  const cmd = comandoMcp();
  const temClaude = spawnSync("claude", ["--version"], { stdio: "ignore" }).status === 0;
  let sim = args.includes("--registrar");
  if (!sim && !args.includes("--sem-registrar") && temClaude && process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    sim = !/^n/i.test((await rl.question("\nRegistrar o Atlas no Claude Code, para todas as pastas? [S/n] ")).trim());
    rl.close();
  }
  if (sim && temClaude) {
    const get = spawnSync("claude", ["mcp", "get", "atlas"], { encoding: "utf8" });
    const r = nomeNoClaude(get.status === 0 ? `${get.stdout}` : null, cmd.join(" "));
    if (r.nome !== "atlas") console.log('Já existe no Claude Code outro servidor MCP chamado "atlas", que não é este programa: ele fica como está, e o Atlas entra como "atlas-sre".');
    if (r.trocar) spawnSync("claude", ["mcp", "remove", "--scope", "user", "atlas"], { stdio: "ignore" });
    if (r.nome === "atlas-sre") spawnSync("claude", ["mcp", "remove", "--scope", "user", "atlas-sre"], { stdio: "ignore" });
    try {
      execFileSync("claude", ["mcp", "add", "--scope", "user", r.nome, "--", ...cmd], { stdio: "ignore" });
      console.log(`✓ Pronto: as próximas sessões do Claude Code já abrem com as ferramentas do Atlas (mcp__${r.nome}__*).`);
      return;
    } catch { console.log("Não foi possível registrar no Claude Code."); }
  }
  console.log(`\nPara registrar numa CLI de IA, use um servidor MCP por stdio chamado "atlas" com este comando:\n\n    ${cmd.join(" ")}\n\nNo Claude Code: claude mcp add --scope user atlas -- ${cmd.join(" ")}`);
}

async function estado() {
  const c = lerConfig(ARQ) ?? sair("Este terminal não está conectado. Rode atlas conectar.");
  const r = await chamar(c, "GET", "/entrada/terminal/eu");
  if (r.status !== 200) sair(`Conectado a ${c.endereco} como ${c.conta}, mas o Atlas recusou a chave: ${r.corpo?.erro ?? r.status}.`);
  console.log(`Conectado a ${c.endereco} como ${r.corpo.conta} (terminal ${r.corpo.terminal}).`);
}

async function desconectar() {
  const c = lerConfig(ARQ);
  if (!c) return sair("Este terminal não estava conectado.", 0);
  const r = await chamar(c, "POST", "/entrada/terminal/desconectar", {});
  rmSync(ARQ, { force: true });
  console.log(r.status === 200 ? "✓ Desconectado: a chave deste terminal não vale mais." : `A chave local foi apagada, mas o Atlas não confirmou (${r.corpo?.erro ?? r.status}). Confira em Configuração › Terminais.`);
}

async function mcp() {
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { StdioServerTransport } = await import("@modelcontextprotocol/sdk/server/stdio.js");
  const { z } = await import("zod");
  const { ferramentasDoTerminal } = await import("./ferramentas.ts");
  let pastaAtual: string | null = null;
  try { const { lerRegistro } = await import("../registro.ts"); pastaAtual = pacoteDaPasta(process.cwd(), lerRegistro()); } catch { /* sem registro legível nesta máquina */ }
  const servidor = new McpServer({ name: "atlas", version: "1.0.0" });
  const pacote = z.string().describe("id do pacote (veja atlas_pacotes)");
  const DEF: Record<string, { descricao: string; esquema: Record<string, any> }> = {
    atlas_pacotes: { descricao: "Os pacotes que a sua conta vê no Atlas, e qual é o desta pasta.", esquema: {} },
    atlas_agentes: { descricao: "Os agentes de um pacote, com o modo máximo de cada um.", esquema: { pacote } },
    atlas_missoes: { descricao: "As missões recentes de um pacote e o estado de cada uma.", esquema: { pacote } },
    atlas_ler_missao: { descricao: "Uma missão: o pedido, o estado, o resultado, os últimos textos do agente e o que espera alguém.", esquema: { pacote, missao: z.number().int() } },
    atlas_abrir_missao: { descricao: "Abre uma missão para um agente de um pacote. A pessoa aprova num cartão no Atlas, com o texto completo; esta ferramenta espera até 10 minutos. O agente só recebe o texto do pedido.", esquema: {
      pacote, agente: z.string().describe("id do agente (veja atlas_agentes)"), pedido: z.string().describe("o pedido completo, com o contexto que o agente precisa (até 8000 caracteres)"),
      modo: z.enum(["leitura", "plano", "propoe", "aceita-edicoes", "auto"]).optional().describe("leitura: só planeja, não muda nada; plano: planeja, a pessoa aprova, depois executa; propoe (padrão): pergunta antes de mudar; aceita-edicoes: aceita edições e comandos de arquivo e pergunta o resto; auto: o modelo decide o que perguntar. O modo máximo do agente continua valendo") } },
    atlas_responder_missao: { descricao: "Manda uma mensagem a uma missão (rodando ou encerrada, se o motor continua). A pessoa aprova num cartão na missão; esta ferramenta espera até 10 minutos.", esquema: {
      pacote, missao: z.number().int(), mensagem: z.string().describe("o texto exato que o agente vai receber") } },
    atlas_pedido: { descricao: "Em que pé está um pedido que esperava o cartão: aberta, entregue, negada, expirada ou falhou.", esquema: { pacote, pedido: z.number().int() } },
  };
  for (const [nome, d] of Object.entries(DEF)) {
    servidor.registerTool(nome, { description: d.descricao, inputSchema: d.esquema }, async (args: any, extra: any) => {
      const c = lerConfig(ARQ);
      if (!c) return { content: [{ type: "text" as const, text: "Este terminal não está conectado ao Atlas. Peça à pessoa para rodar atlas conectar." }], isError: true };
      const token = extra?._meta?.progressToken, sinal: AbortSignal | undefined = extra?.signal;
      let n = 0;
      const f = ferramentasDoTerminal((m, rota, corpo) => chamar(c, m, rota, corpo), {
        sessaoPacote: process.env.ATLAS_SESSAO_PACOTE || null, pastaAtual,
        esperar: (ms) => new Promise((r, falhou) => { const t = setTimeout(r, ms); sinal?.addEventListener("abort", () => { clearTimeout(t); falhou(new Error("a chamada foi cancelada")); }, { once: true }); }),
        // Sem progressToken, o cliente pode desistir em 60 s: aí a ferramenta devolve o número do pedido na hora.
        progresso: token === undefined ? null : (mensagem) => { void extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: ++n, message: mensagem } }).catch(() => {}); },
      });
      try { return { content: [{ type: "text" as const, text: await f[nome](args ?? {}) }] }; }
      catch (e: any) { return { content: [{ type: "text" as const, text: `Não foi possível: ${e?.message ?? e}` }], isError: true }; }
    });
  }
  await servidor.connect(new StdioServerTransport());
}

const recusa = recusarDentroDeMissao(process.env);
if (recusa) sair(recusa);
const [cmd, ...resto] = process.argv.slice(2);
const COMANDOS: Record<string, (a: string[]) => Promise<unknown>> = { conectar, estado, desconectar, mcp };
if (!cmd || !COMANDOS[cmd]) sair("Uso: atlas conectar [endereço] | atlas estado | atlas desconectar | atlas mcp", cmd ? 1 : 0);
await COMANDOS[cmd!](resto);
