/** Ferramentas de leitura do pacote de exemplo (formato do Claude Agent SDK, servidas pelo atlas-mcp). */
import { z } from "zod";
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { MONTAGENS, usoDeDisco, carga } from "./medir.ts";

const ok = (d: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(d, null, 1) }] });

export function ferramentasExemplo(): any[] {
  return [
    tool("disco_local", "Uso de disco das montagens observadas nesta máquina (total, livre, % usado).",
      { montagem: z.string().optional().describe("ex.: /, /var; vazio = todas as observadas") },
      async ({ montagem }) => ok((montagem ? [montagem] : MONTAGENS).map(usoDeDisco))),
    tool("carga_local", "Carga desta máquina: load de 1, 5 e 15 minutos e load por CPU.", {},
      async () => ok(carga())),
  ];
}
