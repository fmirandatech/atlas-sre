/**
 * Execução do agente via Claude Agent SDK.
 *
 * Postura de segurança (as três linhas que importam):
 *  - `permissionMode: "dontAsk"` — nunca prompta e NEGA o que não estiver na
 *    allowlist. É o modo recomendado para headless: um run agendado que trava
 *    esperando aprovação às 07:30 é um run que não acontece.
 *  - `allowedTools` só com `mcp__bomdia__*`. Sem Bash, sem Write, sem Edit, sem
 *    Task. Não há caminho de escrita nem de execução de comando.
 *  - `settingSources: []` — não herda o CLAUDE.md nem as skills da pasta do pacote.
 *    As skills de um pacote podem escrever no sistema de chamados; um agente
 *    read-only não pode tê-las ao alcance. O contexto necessário vai no
 *    system prompt, explícito.
 * NUNCA usar `bypassPermissions` aqui — mesma regra da automação herdada.
 */
import { z } from "zod";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "../../config.ts";
import { ambienteDaIA } from "../motores/ambiente.ts";
import type { JiraApi } from "../chamados/jira-api.ts";
import { buildTools } from "./ferramentas.ts";
import type { MapaBriefing } from "./mapa.ts";

/** O contexto do pacote e os pedidos vêm dos arquivos dele; {dossie}, {de} e {ate} são preenchidos aqui. */
export function textosDoBriefing(m: MapaBriefing, pasta: string, kind: "daily" | "weekly", dossie: string, periodo?: { de: string; ate: string }) {
  const ler = (rel: string) => readFileSync(join(pasta, rel), "utf8");
  const vars: Record<string, string> = { dossie, de: periodo?.de ?? "", ate: periodo?.ate ?? "" };
  const pedido = ler(kind === "weekly" ? m.pedidos.semanal : m.pedidos.diario).replace(/\{(dossie|de|ate)\}/g, (_, k) => vars[k]);
  return { sistema: ler(m.contexto), pedido };
}

/**
 * Opções do query() do briefing. Pura (fora o servidor MCP), testada. Ambiente limpo do pacote (2B):
 * nada de ATLAS_*, do token da assinatura nem do process.env inteiro.
 */
export function opcoesDoBriefing(o: { m: MapaBriefing; pasta: string; kind: "daily" | "weekly"; sistema: string; servidor: unknown; schema: Record<string, unknown> }) {
  return {
    systemPrompt: { type: "preset" as const, preset: "claude_code" as const, append: o.sistema },
    // Sem nenhuma ferramenta nativa (Read, Glob, Grep, Task...): só o MCP de leitura do núcleo.
    tools: [] as string[],
    settingSources: [] as never[],
    strictMcpConfig: true,
    permissionMode: "dontAsk" as const,
    allowedTools: ["mcp__bomdia__*"],
    mcpServers: { bomdia: o.servidor as any },
    outputFormat: { type: "json_schema" as const, schema: o.schema },
    model: o.kind === "weekly" ? o.m.modelos.semanal : o.m.modelos.diario,
    maxTurns: o.m.turnos,
    maxBudgetUsd: o.kind === "weekly" ? o.m.teto_usd.semanal : o.m.teto_usd.diario,
    cwd: config.root,
    env: ambienteDaIA(o.pasta, {
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      // Execuções curtas e espaçadas: sem TTL de 1h, o cache do prompt de sistema nunca é reaproveitado.
      ENABLE_PROMPT_CACHING_1H: "1",
      ...(config.agent.apiKey ? { ANTHROPIC_API_KEY: config.agent.apiKey } : {}),
    }),
  };
}

export const ReportSchema = z.object({
  resumo: z.string().describe("2 a 5 frases: o que mudou e por onde começar"),
  itens: z.array(
    z.object({
      source: z.enum(["jira", "gitlab", "grafana"]),
      ref: z.string().nullable().describe("EXEMPLO-123, 1!1, ou null"),
      url: z.string().nullable(),
      titulo: z.string(),
      motivo: z.string().describe("Por que este item está na lista HOJE"),
      prioridade: z.enum(["alta", "media", "baixa"]),
      categoria: z.enum(["desbloqueado", "aguardando-voce", "novo", "risco", "em-andamento"]),
      esforco: z.enum(["rapido", "medio", "longo"]),
    }),
  ),
  riscos: z.array(z.string()),
  markdown: z.string().describe("Briefing completo em Markdown"),
});

export type Report = z.infer<typeof ReportSchema>;

export type AgentRun = {
  ok: boolean;
  report?: Report;
  error?: string;
  model: string;
  sessionId: string | null;
  costUsd: number | null;
  tokens: unknown;
  numTurns: number | null;
  durationMs: number | null;
  permissionDenials: unknown[];
};

/**
 * O SDK aceita JSON Schema, não Zod. z.toJSONSchema com target draft-7 e
 * io:"output" produz o schema que o modelo precisa cumprir.
 */
function jsonSchema() {
  return z.toJSONSchema(ReportSchema, { target: "draft-7", io: "output" });
}

export async function runAgent(opts: {
  kind: "daily" | "weekly";
  snapshotId: string;
  dossie: string;
  periodo?: { de: string; ate: string };
  m: MapaBriefing; pasta: string; api: JiraApi | null;
}): Promise<AgentRun> {
  const model = opts.kind === "weekly" ? opts.m.modelos.semanal : opts.m.modelos.diario;
  const { sistema, pedido: prompt } = textosDoBriefing(opts.m, opts.pasta, opts.kind, opts.dossie, opts.periodo);

  const base: AgentRun = {
    ok: false, model, sessionId: null, costUsd: null, tokens: null,
    numTurns: null, durationMs: null, permissionDenials: [],
  };

  let last: any = null;
  try {
    for await (const message of query({
      prompt,
      options: opcoesDoBriefing({ m: opts.m, pasta: opts.pasta, kind: opts.kind, sistema, servidor: buildTools(opts.snapshotId, opts.api), schema: jsonSchema() as Record<string, unknown> }) as any,
    })) {
      if (message.type === "result") last = message;
    }
  } catch (err) {
    // query() single-shot lança DEPOIS de emitir o result de erro; se já temos
    // `last`, ele descreve a falha melhor que a exceção.
    if (!last) return { ...base, error: err instanceof Error ? err.message : String(err) };
  }

  if (!last) return { ...base, error: "o agente não emitiu resultado" };

  const metrica: AgentRun = {
    ...base,
    sessionId: last.session_id ?? null,
    costUsd: typeof last.total_cost_usd === "number" ? last.total_cost_usd : null,
    tokens: last.modelUsage ?? last.usage ?? null,
    numTurns: last.num_turns ?? null,
    durationMs: last.duration_ms ?? null,
    permissionDenials: last.permission_denials ?? [],
  };

  if (last.subtype !== "success") {
    return { ...metrica, error: `agente terminou em ${last.subtype}: ${last.result ?? last.errors?.join("; ") ?? ""}` };
  }

  // O structured_output é o contrato; o texto livre é fallback para o caso de
  // uma versão do CLI não preencher o campo.
  const bruto = last.structured_output ?? safeJson(last.result);
  const parsed = ReportSchema.safeParse(bruto);
  if (!parsed.success) {
    return { ...metrica, error: `saída fora do schema: ${parsed.error.issues.slice(0, 3).map((i) => i.path.join(".") + " " + i.message).join("; ")}` };
  }

  return { ...metrica, ok: true, report: parsed.data };
}

function safeJson(text: unknown): unknown {
  if (typeof text !== "string") return text;
  try {
    return JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { return JSON.parse(m[0]); } catch { return null; }
  }
}
