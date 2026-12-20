#!/usr/bin/env node
/**
 * Conversas da ponte (chat lateral). Montado dentro do atlas-core.
 *
 * Processo separado do atlas-web de propósito: o painel continua sem executar
 * nada, e quem conversa com o modelo é este serviço. Postura:
 *  - bind só em 127.0.0.1:8789;
 *  - só aceita requisição com Origin do próprio painel (127.0.0.1:8788 ou
 *    localhost:8788): outra página aberta no navegador não consegue usá-lo;
 *  - ferramentas só de leitura (as do investigador, mcp__atlas__*), sem Bash,
 *    sem escrita, sem SSH, settingSources: [];
 *  - cada conversa é uma sessão do Agent SDK: `claude --resume <id>` a continua
 *    no terminal, aí sim com as ferramentas e regras normais do Claude Code.
 *
 * Rotas:
 *   POST /conversas                {tipo, ref}           -> {id}
 *   GET  /conversas                                      -> últimas 30
 *   GET  /conversas/:id                                  -> mensagens
 *   POST /conversas/:id/mensagem   {texto}               -> SSE (texto, ferramenta, fim, erro)
 */
import { ambienteDaIA, pastaDaMissao } from "../core/motores/ambiente.ts";
import { lerRegistro } from "../registro.ts";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { config, INSTANCIA } from "../config.ts";
import { q, pool } from "../db/client.ts";
import { migrate } from "../db/migrate.ts";
import { origensProprias } from "../dashboard/origem.ts";
import { createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { atlasConfig } from "../core/configuracao.ts";
import { doPacote } from "../core/pacote.ts";
import { ferramentasDeLeitura } from "../mcp/ferramentas-nucleo.ts";
import { montarContexto, type TipoContexto } from "./contexto.ts";

const PORTA = config.core.port;
// Origem da ponte: a porta publicada do atlas-web (em container pode diferir da interna).
const PORTA_WEB = INSTANCIA ? config.dashboard.port : Number(process.env.ATLAS_DASHBOARD_PORTA_PUBLICA ?? config.dashboard.port);
const ORIGENS = origensProprias(PORTA_WEB, config.entrada.atras ? [config.entrada.origem, ...config.entrada.extras] : undefined);

const OP = atlasConfig.operador;
const SYSTEM = `
Você é o Atlas, assistente DevOps de ${OP}, conversando pela interface do Atlas. Escreva SEMPRE em português do
Brasil, direto e descritivo. Nunca use códigos internos sem explicar.

O que você pode: consultar, só leitura, o que as ferramentas do atlas oferecem (inventário, findings
e o que os pacotes acrescentam). Você NÃO executa nada nesta conversa: não tem SSH, não escreve em
sistema externo, não altera arquivo. Quando algo precisar ser feito, entregue o comando exato ou o
texto pronto para ${OP} executar ou colar, e diga onde; ou sugira iniciar uma missão.

- Toda afirmação sobre o ambiente com evidência (o que consultou e o resultado). Sem evidência, "não medido".
- Respostas curtas por padrão; detalhe quando pedirem.
${doPacote.doutrina}
`;

// ---- utilitários HTTP -------------------------------------------------------------

/** Origens das Pontes dos OUTROS pacotes do registro: só podem ler /contagens. */
const ORIGENS_OUTROS = new Set(lerRegistro().filter((r) => r.porta_web !== PORTA_WEB)
  .flatMap((r) => [`http://127.0.0.1:${r.porta_web}`, `http://localhost:${r.porta_web}`]));

/** Quem pode chamar o quê. Pura, testada: outra Ponte só vê /contagens; origem desconhecida, nada. */
export function origemPermitida(origem: string, rota: string, proprias: Set<string>, deOutros: Set<string>): boolean {
  if (proprias.has(origem)) return true;
  return rota === "/contagens" && deOutros.has(origem);
}

function cors(req: IncomingMessage, res: ServerResponse): boolean {
  const origem = String(req.headers.origin ?? "");
  const rota = new URL(req.url ?? "/", "http://x").pathname;
  if (!origemPermitida(origem, rota, ORIGENS, ORIGENS_OUTROS)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("origem não autorizada: este pacote só aceita pedidos da própria interface do Atlas");
    return false;
  }
  res.setHeader("Access-Control-Allow-Origin", origem);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, x-nome");
  return true;
}

async function corpo(req: IncomingMessage): Promise<any> {
  let s = "";
  for await (const ch of req) { s += ch; if (s.length > 64_000) throw new Error("corpo grande demais"); }
  return s ? JSON.parse(s) : {};
}

const json = (res: ServerResponse, code: number, data: unknown) =>
  res.writeHead(code, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(data));

// ---- conversa -----------------------------------------------------------------------

const ocupadas = new Set<number>();

async function responder(id: number, texto: string, res: ServerResponse): Promise<void> {
  const [c] = await q<any>(`SELECT * FROM atlas.conversas WHERE id=$1`, [id]);
  if (!c) return json(res, 404, { erro: "conversa não existe" });
  if (ocupadas.has(id)) return json(res, 409, { erro: "esta conversa ainda está respondendo" });
  ocupadas.add(id);

  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
  const enviar = (ev: string, data: unknown) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
  await q(`INSERT INTO atlas.mensagens (conversa_id, papel, texto) VALUES ($1,'operador',$2)`, [id, texto]);

  // Primeira mensagem leva o contexto do item clicado; as seguintes retomam a sessão.
  let prompt = texto;
  if (!c.session_id) {
    const ctx = await montarContexto(c.contexto_tipo as TipoContexto, c.contexto_ref);
    prompt = `${ctx.texto}\n\nPergunta de ${OP}: ${texto}`;
  }

  // Mesma regra das missões: pasta do pacote, ambiente limpo, sem token de assinatura.
  const pasta = pastaDaMissao();
  const env = ambienteDaIA(pasta, config.agent.apiKey ? { ANTHROPIC_API_KEY: config.agent.apiKey } : {});

  const abort = new AbortController();
  res.on("close", () => abort.abort());
  let resposta = "", sessao: string | null = c.session_id, custo = 0;
  try {
    for await (const m of query({
      prompt,
      options: {
        systemPrompt: { type: "preset", preset: "claude_code", append: SYSTEM },
        settingSources: [], permissionMode: "dontAsk", allowedTools: ["mcp__atlas__*"],
        mcpServers: { atlas: createSdkMcpServer({ name: "atlas", version: "2.0.0", tools: await ferramentasDeLeitura(() => doPacote.ferramentas()) }) },
        model: atlasConfig.motores.claude.perfis.forte, maxTurns: 30, maxBudgetUsd: atlasConfig.missoes.teto_usd,
        includePartialMessages: true, cwd: pasta, env, abortController: abort,
        ...(c.session_id ? { resume: c.session_id } : {}),
      },
    }) as AsyncIterable<any>) {
      if (m.session_id && !sessao) {
        sessao = m.session_id;
        await q(`UPDATE atlas.conversas SET session_id=$2 WHERE id=$1`, [id, sessao]);
        enviar("sessao", { session_id: sessao });
      }
      if (m.type === "stream_event" && m.parent_tool_use_id === null) {
        const e = m.event;
        if (e.type === "content_block_delta" && e.delta?.type === "text_delta") {
          resposta += e.delta.text;
          enviar("texto", { delta: e.delta.text });
        }
        if (e.type === "content_block_start" && e.content_block?.type === "tool_use") {
          enviar("ferramenta", { nome: String(e.content_block.name).replace("mcp__atlas__", "") });
        }
        if (e.type === "message_stop" && resposta && !resposta.endsWith("\n\n")) { resposta += "\n\n"; enviar("texto", { delta: "\n\n" }); }
      }
      if (m.type === "result") {
        custo = typeof m.total_cost_usd === "number" ? m.total_cost_usd : 0;
        if (m.subtype !== "success") enviar("erro", { erro: `a resposta parou: ${m.subtype}` });
      }
    }
    await q(`INSERT INTO atlas.mensagens (conversa_id, papel, texto) VALUES ($1,'atlas',$2)`, [id, resposta.trim() || "(sem texto)"]);
    await q(`UPDATE atlas.conversas SET atualizado_em=now(), custo_usd=custo_usd+$2 WHERE id=$1`, [id, custo]);
    enviar("fim", { session_id: sessao, custo });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!abort.signal.aborted) {
      await q(`INSERT INTO atlas.mensagens (conversa_id, papel, texto) VALUES ($1,'erro',$2)`, [id, msg]);
      enviar("erro", { erro: msg });
    }
  } finally {
    ocupadas.delete(id);
    res.end();
  }
}

// ---- servidor -----------------------------------------------------------------------

/**
 * Rotas de conversa (chat do painel v1). Exportadas para o atlas-core montar no
 * mesmo servidor; devolve false quando a rota não é de conversa.
 */
export async function tratarConversas(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const m = url.pathname.match(/^\/conversas(?:\/(\d+))?(\/mensagem)?$/);
  if (!m) return false;
  const id = m[1] ? Number(m[1]) : null;
  if (req.method === "POST" && !id) {
    const b = await corpo(req);
    const tipo: TipoContexto = ["caso", "frente", "cobranca"].includes(b.tipo) ? b.tipo : "geral";
    const ref = typeof b.ref === "string" ? b.ref.slice(0, 200) : null;
    const ctx = await montarContexto(tipo, ref);
    const [c] = await q<any>(
      `INSERT INTO atlas.conversas (contexto_tipo, contexto_ref, titulo) VALUES ($1,$2,$3) RETURNING id`,
      [tipo, ref, ctx.titulo.slice(0, 200)]);
    json(res, 201, { id: c.id, titulo: ctx.titulo }); return true;
  }
  if (req.method === "GET" && !id) {
    json(res, 200, await q(
      `SELECT id, titulo, contexto_tipo, contexto_ref, session_id, atualizado_em, custo_usd FROM atlas.conversas
        ORDER BY atualizado_em DESC LIMIT 30`)); return true;
  }
  if (req.method === "GET" && id && !m[2]) {
    const [c] = await q<any>(`SELECT id, titulo, session_id, custo_usd FROM atlas.conversas WHERE id=$1`, [id]);
    if (!c) { json(res, 404, { erro: "conversa não existe" }); return true; }
    const msgs = await q(`SELECT papel, texto, criado_em FROM atlas.mensagens WHERE conversa_id=$1 ORDER BY id`, [id]);
    json(res, 200, { ...c, mensagens: msgs, resume: c.session_id ? `cd ${config.root} && claude --resume ${c.session_id}` : null });
    return true;
  }
  if (req.method === "POST" && id && m[2]) {
    const b = await corpo(req);
    const texto = String(b.texto ?? "").trim();
    if (!texto) { json(res, 400, { erro: "mensagem vazia" }); return true; }
    await responder(id, texto.slice(0, 8000), res); return true;
  }
  json(res, 405, { erro: "método não suportado" }); return true;
}

export { cors, corpo, json };

// Execução isolada (legado): o atlas-core monta estas rotas no próprio servidor.
if (import.meta.filename === process.argv[1]) {
  await migrate();
  const server = createServer(async (req, res) => {
    try {
      if (!cors(req, res)) return;
      if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORTA}`);
      if (!(await tratarConversas(req, res, url))) json(res, 404, { erro: "rota não existe" });
    } catch (e) {
      if (!res.headersSent) json(res, 500, { erro: e instanceof Error ? e.message : String(e) });
      else res.end();
    }
  });
  server.listen(PORTA, "127.0.0.1", () => console.log(`atlas-agentd em http://127.0.0.1:${PORTA}`));
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => server.close(() => void pool.end().then(() => process.exit(0))));
}
