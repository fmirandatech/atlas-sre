/**
 * Motor Claude: Claude Agent SDK, com o login do próprio usuário (o Atlas não lê nem repassa o token
 * da assinatura). API Anthropic, Bedrock ou Vertex: pela ANTHROPIC_API_KEY configurada no Atlas ou
 * pelo ambiente que o mise do pacote declara (CLAUDE_CODE_USE_BEDROCK=1, perfil da AWS...).
 *
 * Postura (plano 6A): roda na pasta do pacote como no terminal do usuário, com as ferramentas nativas e as
 * regras de permissão do usuário e da pasta; o que o harness perguntaria vira cartão na Ponte (canUseTool).
 * MCP: o do Atlas e os do .mcp.json do projeto. Ambiente limpo (sem token, sem ATLAS_*, sem o .env).
 */
import { query } from "@anthropic-ai/claude-agent-sdk";
import { readFileSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { config } from "../../config.ts";
import { Fila, type MotorDeAgente, type OpcoesMissao, type Execucao, type ResultadoMotor } from "../motor.ts";
import { resumir } from "../eventos.ts";
import { doPacote } from "../pacote.ts";
import { tmpdir } from "node:os";
import { ambienteDaIA, contextoPessoal, pastaDaMissao } from "./ambiente.ts";
import { prefixoDoMcp, liberadosDoPacote } from "../integracoes.ts";
import { mcpDesligados, mcpLiberados } from "../pacote-yaml.ts";
import { sugestoesDoSempre } from "../harness.ts";
import { SegundoPlano, turnoVazio } from "./segundo-plano.ts";
import { blocosClaude, type AnexoPronto } from "../anexos.ts";


/** Ferramentas de escrita dos pacotes (gitlab_criar_projeto...), que subagente não usa. */
const ESCRITAS_EXTERNAS = (await doPacote.acoesExternas().catch(() => [])).map((a) => `mcp__atlas__${a.nome}`);

/**
 * O MCP do Atlas da missão. O SDK passa esta config na LINHA DE COMANDO da CLI (visível em /proc e para
 * os hooks do pacote): por isso o ambiente do Atlas vai num arquivo 600 que o processo lê e apaga.
 */
export function servidorAtlasMcp(missaoId: number) {
  const arq = join(mkdtempSync(join(tmpdir(), "atlas-mcp-")), "ambiente.json");
  writeFileSync(arq, JSON.stringify(process.env), { mode: 0o600 });
  return {
    type: "stdio" as const,
    command: process.execPath,
    args: [join(config.root, "src", "mcp", "iniciar.ts")],
    env: { ATLAS_MISSAO_ID: String(missaoId), ATLAS_MCP_AMBIENTE: arq },
  };
}

/** Ferramentas nativas que encerram a missão ou pedem resposta fora da Ponte: ficam fora. */
const FORA = ["ScheduleWakeup", "CronCreate", "CronDelete", "CronList", "Monitor", "AskUserQuestion", "EnterPlanMode", "ExitPlanMode"];

/** O harness diz qual caminho exigiu a pergunta, mesmo dentro da pasta: só é "fora" quando está fora. Pura. */
export function foraDaPasta(pasta: string, caminho: string): boolean {
  const r = relative(resolve(pasta), resolve(pasta, caminho));
  return r === ".." || r.startsWith("../") || isAbsolute(r);
}

/** As opções do query() de uma missão. Pura (fora o servidor MCP do Atlas): testada. */
export function opcoesDaMissao(o: OpcoesMissao, ctx: { pasta: string; ambiente: Record<string, string>; pessoal: string; mcpDoProjeto?: Record<string, any>; mcpDesligados?: string[]; mcpLiberados?: Record<string, any> }): Record<string, any> {
  const modo = o.modo ?? "default";
  // MCPs desligados neste pacote (plano 11): os do projeto nem entram; os do usuário e do claude.ai têm as ferramentas recusadas.
  const desligados = (ctx.mcpDesligados ?? []).filter((n) => n !== "atlas");
  // Os do projeto mais os do Claude Code da pessoa que ela liberou para este pacote (plano 11); o desligar vale sobre todos.
  const doProjeto = Object.fromEntries(Object.entries({ ...(ctx.mcpLiberados ?? {}), ...(ctx.mcpDoProjeto ?? {}) }).filter(([n]) => n !== "atlas" && !desligados.includes(n)));
  return {
    systemPrompt: { type: "preset", preset: "claude_code", append: o.sistema + ctx.pessoal },
    // Como no terminal do usuário: regras de permissão, hooks e skills do usuário, do projeto e locais.
    settingSources: ["user", "project", "local"],
    // MCP: o do Atlas e os do projeto (.mcp.json) vão aqui; os do usuário e do claude.ai vêm pelas settingSources (verificado em 18/12).
    strictMcpConfig: true,
    skills: "all",
    permissionMode: modo,
    ...(modo === "bypassPermissions" ? { allowDangerouslySkipPermissions: true } : {}),
    allowedTools: ["mcp__atlas__*"],
    disallowedTools: [...FORA, ...desligados.map(prefixoDoMcp)],
    includePartialMessages: true,
    // Subagente sempre em primeiro plano (ferramenta que não pede permissão não passa pelo canUseTool).
    hooks: {
      PreToolUse: [{
        matcher: "Agent|Task",
        hooks: [async (h: any) => ({
          hookSpecificOutput: { hookEventName: "PreToolUse", updatedInput: { ...(h.tool_input ?? {}), run_in_background: false } },
        })],
      }],
    },
    // Só chega aqui o que o harness perguntaria: vira cartão na Ponte.
    canUseTool: async (nome: string, entrada: any, op: any = {}) => {
      if (nome === "Task" || nome === "Agent") return { behavior: "allow", updatedInput: { ...entrada, run_in_background: false } };
      if (nome.startsWith("mcp__atlas__")) return { behavior: "allow", updatedInput: entrada };
      if (!o.pedirPermissao) return { behavior: "deny", message: "sem como perguntar ao operador nesta execução" };
      const sugestoes = sugestoesDoSempre(op.suggestions ?? [], o.podeAceitarEdicoes === true);
      const r = await o.pedirPermissao({ nome, entrada, titulo: op.title ?? null, motivo: op.decisionReason ?? null, caminhoBloqueado: op.blockedPath && foraDaPasta(ctx.pasta, op.blockedPath) ? op.blockedPath : null, sugestoes, sinal: op.signal });
      if (r.decisao === "negar") return { behavior: "deny", message: r.motivo ? `o operador negou: ${r.motivo}` : "o operador negou" };
      return { behavior: "allow", updatedInput: entrada,
        ...(r.decisao === "sempre" && sugestoes.length ? { updatedPermissions: sugestoes } : {}) };
    },
    mcpServers: { ...doProjeto, atlas: servidorAtlasMcp(o.missaoId) },
    ...(o.subagentes ? {
      agents: Object.fromEntries(Object.entries(o.subagentes).map(([id, s]) => [id, {
        description: s.descricao, prompt: s.sistema, model: s.perfil === "rapido" ? "haiku" : "sonnet",
        // Escrita fora (GitLab, GitOps, Vault) é só do líder: subagente pesquisa e revisa.
        disallowedTools: [...ESCRITAS_EXTERNAS, ...FORA],
      }])),
    } : {}),
    model: o.modelo,
    ...(o.esforco ? { effort: o.esforco } : {}),
    maxTurns: o.maxTurnos,
    maxBudgetUsd: o.tetoUsd,
    cwd: ctx.pasta,
    env: ctx.ambiente,
    ...(o.retomarSessao ? { resume: o.retomarSessao } : {}),
  };
}

/** Servidores MCP do projeto (.mcp.json na pasta do pacote), como o Claude Code leria. Ilegível: nenhum. */
export function mcpDoProjeto(pasta: string): Record<string, any> {
  const arq = join(pasta, ".mcp.json");
  if (!existsSync(arq)) return {};
  try { const d = JSON.parse(readFileSync(arq, "utf8")); const s = d?.mcpServers; if (!s || typeof s !== "object") return {}; delete s.atlas; return s; }
  catch { return {}; }
}

export const motorClaude: MotorDeAgente = {
  id: "claude",
  nome: "Claude (Agent SDK)",
  capacidades: { transmitir: true, intervir: true, interromper: true, retomarNoTerminal: true, subagentes: true, custo: true },
  comandoTerminal: (sessao, pasta) => `cd '${(pasta ?? pastaDaMissao()).replace(/'/g, `'\\''`)}' && claude --resume ${sessao}`,
  herdr: { kind: "claude", get cwd() { return pastaDaMissao(); }, args: (sessao) => ["--resume", sessao] },

  iniciar(o: OpcoesMissao): Execucao {
    const entrada = new Fila<any>();
    const msg = (texto: string, anexos: AnexoPronto[] = []) =>
      ({ type: "user", message: { role: "user", content: blocosClaude(texto, anexos) }, parent_tool_use_id: null, session_id: "" });
    entrada.empurrar(msg(o.pedido, o.anexos ?? []));

    const pasta = pastaDaMissao();
    const ambiente = ambienteDaIA(pasta, { ATLAS_MISSAO_ID: String(o.missaoId), ...(config.agent.apiKey ? { ANTHROPIC_API_KEY: config.agent.apiKey } : {}) });
    // Na cópia de trabalho (plano 10), o cwd e o .mcp.json são os dela; o ambiente (mise, credenciais) é o do pacote.
    const cwd = o.pasta ?? pasta;
    const consulta = query({ prompt: entrada as any, options: opcoesDaMissao(o, { pasta: cwd, ambiente, pessoal: contextoPessoal(), mcpDoProjeto: mcpDoProjeto(cwd), mcpDesligados: mcpDesligados(pasta), mcpLiberados: liberadosDoPacote(pasta, mcpLiberados(pasta)) }) as any });

    const nomesSub = new Map<string, string>();
    const ocultos = new Set<string>();   // tool_use_id do Task -> nome do subagente
    let texto = "", sessao: string | null = o.retomarSessao ?? null;
    const pendentes = new Set<string>();   // subagente que ficou rodando em segundo plano (não devia)
    const falas = new Map<string, { bloco: number; texto: string }>();   // fala em curso por agente (balão ao vivo)
    let blocos = 0;
    // O último resultado, guardado enquanto a missão espera um comando em segundo plano.
    let guardado: ResultadoMotor | null = null;
    const segundoPlano = new SegundoPlano({ prazoMs: 30 * 60_000, folgaMs: 20_000, encerrar: (motivo, rodando) => {
      if (motivo === "prazo") o.emitir("erro", { mensagem: `encerrei a missão depois de 30 minutos à espera de um comando em segundo plano, que foi interrompido: ${rodando.join("; ")}` });
      entrada.fechar();
    } });

    const terminado: Promise<ResultadoMotor> = (async () => {
      try {
        for await (const m of consulta as AsyncIterable<any>) {
          if (m.session_id && !sessao) { sessao = m.session_id as string; o.aoAbrirSessao?.(sessao); }
          const agente = m.parent_tool_use_id ? (nomesSub.get(m.parent_tool_use_id) ?? "subagente") : null;
          if (m.type === "system" && m.subtype === "background_tasks_changed") {
            segundoPlano.mudou(m.tasks ?? []);
            if (!m.tasks?.length) pendentes.clear();
            continue;
          }
          // Sinais ao vivo (mensagens parciais): pensando, escrevendo, preparando ferramenta.
          if (m.type === "stream_event") {
            const ev = m.event ?? {};
            if (ev.type === "message_start") { if (!agente) segundoPlano.agenteVoltou(); o.sinal?.("pensando", null, agente); }
            else if (ev.type === "content_block_start") {
              const b = ev.content_block ?? {};
              if (b.type === "tool_use") o.sinal?.("ferramenta", String(b.name ?? "").replace(/^mcp__atlas__/, ""), agente);
              else if (b.type === "text") { o.sinal?.("escrevendo", null, agente); falas.set(agente ?? "", { bloco: ++blocos, texto: "" }); }
              else o.sinal?.("pensando", null, agente);
            } else if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
              const f = falas.get(agente ?? "");
              if (f) { f.texto += String(ev.delta.text ?? ""); if (f.texto.length > 4000) f.texto = f.texto.slice(-2000); o.fala?.(f.bloco, f.texto, agente); }
            }
            continue;
          }
          if (m.type === "assistant") {
            for (const b of m.message?.content ?? []) {
              if (b.type === "text" && b.text?.trim()) {
                if (!agente) texto += b.text + "\n\n";
                o.emitir("texto", { texto: b.text }, agente);
              }
              if (b.type === "tool_use") {
                if ((b.name === "Task" || b.name === "Agent") && b.input?.subagent_type) {
                  nomesSub.set(b.id, b.input.subagent_type);
                  o.emitir("subagente", { nome: b.input.subagent_type, fase: "inicio", tarefa: resumir(b.input.prompt ?? b.input.description ?? "", 300) }, agente);
                } else if (b.name === "ToolSearch") {
                  ocultos.add(b.id);   // busca interna de ferramentas do motor: não interessa à transmissão
                } else {
                  o.emitir("ferramenta", { id: b.id, nome: String(b.name).replace(/^mcp__atlas__/, ""), entrada: b.input }, agente);
                }
              }
            }
          }
          if (m.type === "user") {
            for (const b of (Array.isArray(m.message?.content) ? m.message.content : [])) {
              if (b.type !== "tool_result") continue;
              const conteudo = Array.isArray(b.content) ? b.content.map((c: any) => c.text ?? "").join("\n") : b.content;
              if (ocultos.has(b.tool_use_id)) continue;
              if (nomesSub.has(b.tool_use_id)) {
                if (/Async agent launched/i.test(String(conteudo))) pendentes.add(nomesSub.get(b.tool_use_id)!);
                o.emitir("subagente", { nome: nomesSub.get(b.tool_use_id), fase: "fim", resumo: resumir(conteudo, 400) }, agente);
              } else {
                o.emitir("resultado", { id: b.tool_use_id, resumo: resumir(conteudo, 500), erro: !!b.is_error }, agente);
              }
            }
          }
          if (m.type === "result" && turnoVazio(m)) {
            // A resposta ainda vem. Se não vier na folga, a missão termina dizendo isso.
            guardado ??= { ok: false, texto: "", erro: "o agente encerrou sem responder; mande a mensagem de novo", sessao, custoUsd: 0, turnos: 0 };
            segundoPlano.esperar();
            continue;
          }
          if (m.type === "result") {
            o.emitir("custo", { custo_usd: m.total_cost_usd ?? null, turnos: m.num_turns ?? null });
            // Sem intervenção pendente, a missão acaba quando o agente termina o turno.
            if (m.subtype === "success" && entrada.vazia && segundoPlano.temQueEsperar()) {
              guardado = { ok: true, texto: (m.result ?? texto).trim(), sessao, custoUsd: m.total_cost_usd ?? null, turnos: m.num_turns ?? null };
              segundoPlano.esperar();
              o.sinal?.("ferramenta", "um comando em segundo plano", null);
              continue;
            }
            if (entrada.vazia) entrada.fechar();
            if (m.subtype !== "success") {
              return { ok: false, texto, erro: `parou: ${m.subtype}`, sessao, custoUsd: m.total_cost_usd ?? null, turnos: m.num_turns ?? null };
            }
            if (entrada.vazia) {
              // Rede de segurança: não chamar de concluída a missão que parou esperando um subagente.
              if (pendentes.size) {
                return { ok: false, texto: (m.result ?? texto).trim(), sessao, custoUsd: m.total_cost_usd ?? null, turnos: m.num_turns ?? null,
                  erro: `o agente encerrou esperando o subagente ${[...pendentes].join(", ")}; continue a missão para ele concluir` };
              }
              return { ok: true, texto: (m.result ?? texto).trim(), sessao, custoUsd: m.total_cost_usd ?? null, turnos: m.num_turns ?? null };
            }
          }
        }
        return guardado ?? { ok: true, texto: texto.trim(), sessao, custoUsd: null, turnos: null };
      } catch (e) {
        return { ok: false, texto, erro: e instanceof Error ? e.message : String(e), sessao, custoUsd: guardado?.custoUsd ?? null, turnos: guardado?.turnos ?? null };
      } finally { segundoPlano.parar(); }
    })();

    return {
      enviar: (t, anexos) => entrada.empurrar(msg(t, anexos ?? [])),
      interromper: async () => { entrada.fechar(); await (consulta as any).interrupt?.().catch(() => {}); },
      mudarModo: async (modo) => { await (consulta as any).setPermissionMode?.(modo); },
      terminado,
    };
  },
};
