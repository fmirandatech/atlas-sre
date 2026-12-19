// Servidor MCP de chamados falso (dados inventados) para os testes do núcleo.
//   --registro <arq>   grava cada chamada de escrita (comentar) numa linha JSON
//   --morrer-depois N  encerra o processo depois de N chamadas de ferramenta
import { appendFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const arg = (n: string) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };
const registro = arg("--registro");
const morrer = Number(arg("--morrer-depois") ?? 0);
let chamadas = 0;
const conta = () => { chamadas++; if (morrer && chamadas > morrer) process.exit(0); };
const texto = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v) }] });

const pessoa = (nome: string, id: string) => ({ display_name: nome, account_id: id });
const EU = pessoa("Ana Operadora", "id-ana");
const chamado = (n: number, extra: Record<string, unknown> = {}) => ({
  key: `PROJ-${n}`, summary: `Chamado ${n}`, status: { name: "Em andamento" }, priority: { name: n === 2 ? "High" : "Medium" },
  project: { key: "PROJ" }, time: { name: "plataforma" }, reporter: pessoa("Rui Cliente", "id-rui"), assignee: EU,
  created: "2026-12-01 10:00:00 UTC", updated: `2026-12-1${n}T10:00:00.000+0000`, labels: [], comments: [],
  description: `Descrição do chamado ${n}`, issue_type: { name: "Tarefa" }, ...extra,
});
const TODOS = [
  chamado(1, { comments: [{ author: pessoa("Rui Cliente", "id-rui"), created: "2026-12-10T09:00:00.000+0000", body: "alguma novidade?" }] }),
  chamado(2, { comments: [{ author: EU, created: "2026-12-12T09:00:00.000+0000", body: "@Rui Cliente pode testar?" }] }),
  chamado(3, { assignee: pessoa("Bia Outra", "id-bia") }),
];

const s = new McpServer({ name: "falso", version: "1.0.0" });
s.registerTool("buscar", { inputSchema: { consulta: z.string(), pagina: z.string().optional() }, annotations: { readOnlyHint: true } },
  async ({ pagina }) => { conta(); return texto(pagina === "2" ? { issues: TODOS.slice(2) } : { issues: TODOS.slice(0, 2), proxima: "2" }); });
s.registerTool("quem_sou", { inputSchema: {}, annotations: { readOnlyHint: true } }, async () => { conta(); return texto({ user: EU }); });
s.registerTool("ler", { inputSchema: { chave: z.string() }, annotations: { readOnlyHint: true } },
  async ({ chave }) => { conta(); const c = TODOS.find((x) => x.key === chave); return c ? texto(c) : { ...texto(`não existe ${chave}`), isError: true }; });
s.registerTool("usuarios", { inputSchema: { busca: z.string(), chave: z.string().optional() }, annotations: { readOnlyHint: true } },
  async ({ busca }) => {
    conta();
    const todos = [pessoa("Rui Cliente", "id-rui"), pessoa("Bia Outra", "id-bia"), pessoa("Bia Outra", "id-bia2")];
    return texto({ users: todos.filter((u) => u.display_name.toLowerCase().startsWith(busca.toLowerCase())) });
  });
s.registerTool("comentar", { inputSchema: { chave: z.string(), corpo: z.string() } },
  async ({ chave, corpo }) => { conta(); if (registro) appendFileSync(registro, JSON.stringify({ chave, corpo }) + "\n"); return texto({ success: true, comment: { id: "c-99" } }); });
await s.connect(new StdioServerTransport());
