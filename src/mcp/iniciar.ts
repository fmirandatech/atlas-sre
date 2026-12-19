/**
 * Partida do MCP do Atlas de uma missão: carrega o ambiente do Atlas do arquivo 600 que o motor
 * gravou (e apaga), em vez de recebê-lo pela linha de comando da CLI, e só então sobe o servidor.
 */
import { readFileSync, rmSync } from "node:fs";
import { dirname } from "node:path";

const arq = process.env.ATLAS_MCP_AMBIENTE;
if (arq) {
  try { Object.assign(process.env, JSON.parse(readFileSync(arq, "utf8")), { ATLAS_MISSAO_ID: process.env.ATLAS_MISSAO_ID }); }
  finally { rmSync(dirname(arq), { recursive: true, force: true }); delete process.env.ATLAS_MCP_AMBIENTE; }
}
await import("./atlas-mcp.ts");
