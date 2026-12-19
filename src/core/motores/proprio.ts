/**
 * Motor próprio do Atlas: o laço do agente roda aqui, sobre o AI SDK (pacote `ai`),
 * com qualquer provedor que tenha chamada de ferramenta. É o que permite usar o
 * Atlas sem Claude Code: Bedrock (Llama, Nova, Mistral...), Azure OpenAI, Gemini,
 * ou qualquer API compatível com a da OpenAI (vLLM, Ollama, LiteLLM).
 *
 * Configuração (env ou config.env):
 *   ATLAS_PROPRIO_PROVEDOR = bedrock | openai-compativel
 *   ATLAS_PROPRIO_MODELO_<PERFIL> = id do modelo para rapido | forte | maximo
 *   bedrock: AWS_REGION + credenciais da cadeia padrão da AWS (perfil, SSO, env)
 *   openai-compativel: ATLAS_PROPRIO_URL + ATLAS_PROPRIO_CHAVE
 *
 * Ferramentas: só as do atlas-mcp (onde mora o portão), pelo cliente MCP stdio.
 * Times: cada subagente vira uma ferramenta `delegar_<nome>` que roda um laço
 * aninhado com o prompt do papel.
 */
import { streamText, stepCountIs, tool, jsonSchema, type ModelMessage } from "ai";
import { atlasConfig } from "../configuracao.ts";
import { textoComAnexos } from "../anexos.ts";
import { createMCPClient } from "@ai-sdk/mcp";
import { StdioMCPTransport } from "@ai-sdk/mcp/mcp-stdio";
import { z } from "zod";
import { servidorAtlasMcp } from "./claude.ts";
import { resumir } from "../eventos.ts";
import { Fila, type MotorDeAgente, type OpcoesMissao, type Execucao, type ResultadoMotor } from "../motor.ts";

const env = (k: string, padrao = "") => process.env[`ATLAS_${k}`] ?? padrao;

async function modelo(id: string): Promise<any> {
  const provedor = env("PROPRIO_PROVEDOR", "bedrock");
  if (provedor === "bedrock") {
    const { createAmazonBedrock } = await import("@ai-sdk/amazon-bedrock");
    // Cadeia padrão da AWS (perfil, SSO, variáveis): carregada só quando usada.
    const { fromNodeProviderChain } = await import("@aws-sdk/credential-providers" as any).catch(() => {
      throw new Error("motor próprio com Bedrock precisa de @aws-sdk/credential-providers (npm install)");
    });
    return createAmazonBedrock({ region: process.env.AWS_REGION ?? "us-east-1", credentialProvider: fromNodeProviderChain() })(id);
  }
  if (provedor === "openai-compativel") {
    const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible");
    return createOpenAICompatible({ name: "atlas", baseURL: env("PROPRIO_URL"), apiKey: env("PROPRIO_CHAVE") || undefined })(id);
  }
  throw new Error(`provedor desconhecido: ${provedor}`);
}

export const motorProprio: MotorDeAgente = {
  id: "proprio",
  nome: "Motor próprio (multi-provedor)",
  // Sem custo em US$ (varia por provedor; registramos tokens) e sem terminal de retomada.
  capacidades: { transmitir: true, intervir: true, interromper: true, retomarNoTerminal: false, subagentes: true, custo: false },
  // Só aparece no painel quando há modelo nos perfis (atlas.config.yaml ou ATLAS_PROPRIO_MODELO_*)
  // e, no provedor OpenAI-compatível, a URL do servidor.
  configurado() {
    const temModelo = Object.values(atlasConfig.motores.proprio.perfis ?? {}).some(Boolean);
    return temModelo && (env("PROPRIO_PROVEDOR", "bedrock") !== "openai-compativel" || !!env("PROPRIO_URL"));
  },

  iniciar(o: OpcoesMissao): Execucao {
    const abort = new AbortController();
    const intervencoes = new Fila<string>();
    const historico: ModelMessage[] = [{ role: "user", content: textoComAnexos(o.pedido, o.anexos ?? []) }];
    let tokens = 0, passos = 0, textoFinal = "";

    const terminado: Promise<ResultadoMotor> = (async () => {
      const mcp = await createMCPClient({ transport: new StdioMCPTransport(servidorAtlasMcp(o.missaoId)) });
      try {
        const m = await modelo(o.modelo);
        const ferramentasAtlas = await mcp.tools();

        // Subagentes: cada um vira uma ferramenta que roda um laço aninhado.
        const delegacoes: Record<string, any> = {};
        for (const [nome, s] of Object.entries(o.subagentes ?? {})) {
          delegacoes[`delegar_${nome.replace(/[^a-z0-9_]/gi, "_")}`] = tool({
            description: `Delega uma tarefa ao subagente ${nome}: ${s.descricao}`,
            inputSchema: jsonSchema(z.toJSONSchema(z.object({ tarefa: z.string() })) as any),
            execute: async ({ tarefa }: any) => {
              o.emitir("subagente", { nome, fase: "inicio", tarefa: resumir(tarefa, 300) });
              const sub = streamText({
                model: m, system: s.sistema, prompt: tarefa, tools: ferramentasAtlas,
                stopWhen: stepCountIs(Math.min(15, o.maxTurnos)), abortSignal: abort.signal,
              });
              const txt = await sub.text;
              o.emitir("subagente", { nome, fase: "fim", resumo: resumir(txt, 400) });
              return txt;
            },
          });
        }

        // Laço: roda até o agente parar; se o operador interveio, roda de novo com a instrução.
        for (;;) {
          const r = streamText({
            model: m, system: o.sistema, messages: historico, tools: { ...ferramentasAtlas, ...delegacoes },
            stopWhen: stepCountIs(o.maxTurnos), abortSignal: abort.signal,
          });
          let bloco = "";
          for await (const parte of r.fullStream as AsyncIterable<any>) {
            if (parte.type === "text-delta") bloco += parte.text ?? parte.delta ?? "";
            if (parte.type === "tool-call") {
              if (bloco.trim()) { o.emitir("texto", { texto: bloco }); textoFinal += bloco + "\n\n"; bloco = ""; }
              if (!String(parte.toolName).startsWith("delegar_")) o.emitir("ferramenta", { nome: parte.toolName, entrada: parte.input ?? parte.args });
            }
            if (parte.type === "tool-result" && !String(parte.toolName).startsWith("delegar_")) {
              o.emitir("resultado", { resumo: resumir(parte.output ?? parte.result, 500) });
            }
            if (parte.type === "finish-step") passos++;
          }
          if (bloco.trim()) { o.emitir("texto", { texto: bloco }); textoFinal += bloco + "\n\n"; }
          const uso = await r.totalUsage;
          tokens += uso?.totalTokens ?? 0;
          o.emitir("custo", { custo_usd: null, tokens, turnos: passos });
          historico.push(...((await r.response).messages as ModelMessage[]));

          if (intervencoes.vazia) break;
          for await (const t of intervencoes) {
            historico.push({ role: "user", content: t });
            if (intervencoes.vazia) break;
          }
        }
        return { ok: true, texto: textoFinal.trim(), sessao: null, custoUsd: null, turnos: passos };
      } catch (e) {
        return { ok: false, texto: textoFinal, erro: abort.signal.aborted ? "interrompida" : (e instanceof Error ? e.message : String(e)), sessao: null, custoUsd: null, turnos: passos };
      } finally {
        await mcp.close().catch(() => {});
      }
    })();

    return {
      enviar: (t, anexos) => intervencoes.empurrar(textoComAnexos(t, anexos ?? [])),
      interromper: async () => abort.abort(),
      terminado,
    };
  },
};
