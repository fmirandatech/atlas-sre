/**
 * Síntese das frentes pelo Agent SDK: estado e próximo passo de cada frente,
 * e para cada cobrança se vale cobrar e o rascunho do follow-up.
 * Mesma postura do investigador: só leitura (mcp__atlas__*), sem herdar settings.
 */
import { z } from "zod";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { config } from "../../config.ts";
import { ambienteDaIA } from "../motores/ambiente.ts";
import type { JiraApi } from "../chamados/jira-api.ts";
import type { MapaFrentes } from "../briefing/mapa.ts";
import type { Frente, Cobranca } from "./coletar.ts";

export const SinteseSchema = z.object({
  panorama: z.string().describe("2 a 4 frases: onde está o peso hoje, o que destrava mais coisa, o que está esquecido."),
  frentes: z.array(z.object({
    id: z.string(),
    estado: z.string().describe("Uma frase: em que pé está, com o fato mais recente."),
    proximo_passo: z.string().describe("Uma frase começando por verbo no infinitivo, concreta. Ex.: 'Responder o Rui confirmando a data da janela'."),
    prioridade: z.enum(["alta", "media", "baixa", "arquivar"]).describe("arquivar = parado há muito tempo e sem sinal de que ainda importa"),
  })),
  cobrancas: z.array(z.object({
    id: z.string(),
    vale_cobrar: z.boolean(),
    porque: z.string().describe("Uma frase: por que vale (ou não) cobrar agora."),
    rascunho: z.string().nullable().describe("Mensagem pronta, 1ª pessoa do singular, 2 a 4 linhas, cordial e objetiva, citando o pedido concreto. Sem travessão, sem emoji, sem título. null se não vale cobrar."),
  })),
});
export type Sintese = z.infer<typeof SinteseSchema>;

/** Ferramentas de leitura da síntese: o chamado pela API do pacote e a nota dele no diário. */
export function ferramentasDaSintese(api: JiraApi | null, nota: (chave: string) => string | null) {
  const ok = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
  const CHAVE = /^[A-Z][A-Z0-9]{1,15}-\d{1,7}$/;
  return createSdkMcpServer({ name: "atlas", version: "1.0.0", tools: [
    tool("jira_chamado", "Lê um chamado (campos e os últimos comentários) pela API do sistema de chamados. Só leitura.", { chave: z.string() }, async ({ chave }) => {
      if (!CHAVE.test(chave) || !api) return ok("chave inválida ou sistema de chamados não declarado");
      const i = await api("GET", `/rest/api/3/issue/${chave}?fields=summary,status,assignee,reporter,labels,updated,comment`).catch((e: any) => ({ erro: String(e?.message ?? e) }));
      return ok(JSON.stringify(i).slice(0, 20000));
    }),
    tool("nota_chamado", "Lê a nota do chamado no diário do pacote. Só leitura.", { chave: z.string() }, async ({ chave }) => ok(CHAVE.test(chave) ? nota(chave) ?? "sem nota" : "chave inválida")),
  ] });
}

/** Opções do query() da síntese. Pura (fora o servidor MCP), testada: ambiente limpo, só leitura. */
export function opcoesDaSintese(o: { m: MapaFrentes; pasta: string; servidor: unknown; schema: Record<string, unknown> }) {
  return {
    systemPrompt: { type: "preset" as const, preset: "claude_code" as const, append: readFileSync(join(o.pasta, o.m.contexto), "utf8") },
    // Sem nenhuma ferramenta nativa (Read, Glob, Grep, Task...): só o MCP de leitura do núcleo.
    tools: [] as string[],
    settingSources: [] as never[], strictMcpConfig: true, permissionMode: "dontAsk" as const, allowedTools: ["mcp__atlas__*"],
    mcpServers: { atlas: o.servidor as any },
    outputFormat: { type: "json_schema" as const, schema: o.schema },
    model: o.m.modelo, maxTurns: 30, maxBudgetUsd: o.m.teto_usd, cwd: config.root,
    env: ambienteDaIA(o.pasta, { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ...(config.agent.apiKey ? { ANTHROPIC_API_KEY: config.agent.apiKey } : {}) }),
  };
}

function linhaFrente(f: Frente): string {
  const p = f.principal;
  const uc = p?.detalhe?.ultimo_comentario as any;
  const partes = [
    `### ${f.id} | ${f.titulo}`,
    p ? `status: ${p.status} · bola: ${f.bola.com === "comigo" ? "comigo" : `com ${f.bola.quem}`} (${f.bola.motivo}) há ${Math.floor(f.dias)} d` : `bola: comigo (${f.bola.motivo})`,
    p?.tipo === "jira" ? `responsável: ${p.detalhe.responsavel ?? "-"} · requisitante: ${p.detalhe.requisitante ?? "-"} · time: ${p.detalhe.time ?? "-"}` : "",
    uc ? `último comentário (${uc.autor}, ${String(uc.em).slice(0, 10)}): ${String(uc.texto).replace(/\s+/g, " ").slice(0, 280)}` : "",
    ...f.mrs.map((m) => `MR ${m.ref}: ${m.titulo.slice(0, 80)} (${m.bola.motivo})`),
    ...f.sessoes.slice(0, 2).map((s) => `sessão ${s.inicio.slice(0, 10)} "${s.titulo}"${s.pendente ? ` · pendente: ${s.pendente.slice(0, 220)}` : ""}`),
  ];
  return partes.filter(Boolean).join("\n");
}

export async function sintetizar(fs: Frente[], cs: Cobranca[], ctx: { m: MapaFrentes; pasta: string; api: JiraApi | null; nota: (chave: string) => string | null }) {
  const dossie = `# Frentes (${fs.length})\n\n${fs.map(linhaFrente).join("\n\n")}\n\n# Cobranças (${cs.length})\n\n` +
    cs.map((c) => `- ${c.id} | ${c.ref} "${c.titulo.slice(0, 80)}" · esperando ${c.quem} há ${c.dias} d (${c.motivo})`).join("\n");

  let last: any = null;
  try {
    for await (const m of query({
      prompt: `Organize as frentes e cobranças abaixo no formato pedido.\n\n${dossie}`,
      options: opcoesDaSintese({ m: ctx.m, pasta: ctx.pasta, servidor: ferramentasDaSintese(ctx.api, ctx.nota), schema: z.toJSONSchema(SinteseSchema, { target: "draft-7", io: "output" }) as Record<string, unknown> }) as any,
    })) if (m.type === "result") last = m;
  } catch (e) {
    if (!last) return { ok: false as const, erro: e instanceof Error ? e.message : String(e) };
  }
  const met = { custo: last?.total_cost_usd ?? null, turnos: last?.num_turns ?? null, modelo: ctx.m.modelo };
  if (!last || last.subtype !== "success") return { ok: false as const, erro: `síntese terminou em ${last?.subtype ?? "nada"}`, ...met };
  const p = SinteseSchema.safeParse(last.structured_output);
  if (!p.success) return { ok: false as const, erro: "síntese fora do contrato", ...met };
  return { ok: true as const, sintese: p.data, ...met };
}
