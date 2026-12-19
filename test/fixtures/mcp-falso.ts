// Servidor MCP mínimo para os testes das integrações: uma ferramenta de leitura anotada e uma sem anotação.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const s = new McpServer({ name: "falso", version: "1.0.0" });
s.registerTool("ler_coisa", { description: "lê uma coisa", inputSchema: { id: z.string() }, annotations: { readOnlyHint: true } },
  async ({ id }) => ({ content: [{ type: "text", text: `coisa ${id}` }] }));
s.registerTool("mudar_coisa", { description: "muda uma coisa", inputSchema: { id: z.string() } },
  async ({ id }) => ({ content: [{ type: "text", text: `mudou ${id}` }] }));
s.registerTool("eco_env", { description: "devolve uma variável do ambiente", inputSchema: { nome: z.string() }, annotations: { readOnlyHint: true } },
  async ({ nome }) => ({ content: [{ type: "text", text: process.env[nome] ?? "(ausente)" }] }));
// --travar-lista: responde ao initialize mas nunca ao tools/list (servidor pendurado).
if (process.argv.includes("--travar-lista")) {
  const { ListToolsRequestSchema } = await import("@modelcontextprotocol/sdk/types.js");
  s.server.setRequestHandler(ListToolsRequestSchema, () => new Promise(() => {}));
}
await s.connect(new StdioServerTransport());
