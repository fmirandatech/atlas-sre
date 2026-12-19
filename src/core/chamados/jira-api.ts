/**
 * A API do sistema de chamados declarada no mapa (chamados.api), para as escritas que o MCP não faz
 * bem (encaminhar). A credencial vem de um arquivo do pacote e só vai ao endereço dos chamados.
 * Escrita não é repetida; erro diz método, caminho e status, nunca a credencial.
 */
import type { MapaChamados } from "./mapeamento.ts";

export type JiraApi = (metodo: "GET" | "POST" | "PUT", caminho: string, corpo?: unknown) => Promise<any>;

export function jiraApi(mapa: MapaChamados): JiraApi {
  const api = mapa.api;
  if (!api) throw new Error("o pacote não declara chamados.api no .atlas/pacote.yaml");
  return async (metodo, caminho, corpo) => {
    const { readEnvFile } = await import("../../config.ts");
    const env = readEnvFile(api.credencial.arquivo);
    const usuario = env[api.credencial.usuario], token = env[api.credencial.token];
    if (!usuario || !token) throw new Error(`a credencial da API de chamados não está em ${api.credencial.arquivo}`);
    const semQuery = caminho.split("?")[0];
    let r: Response;
    try {
      r = await fetch(`${api.base}${caminho}`, {
        method: metodo, signal: AbortSignal.timeout(20_000), redirect: "error",
        headers: { Authorization: "Basic " + Buffer.from(`${usuario}:${token}`).toString("base64"), Accept: "application/json", ...(corpo ? { "Content-Type": "application/json" } : {}) },
        body: corpo ? JSON.stringify(corpo) : undefined,
      });
    } catch (e: any) {
      throw new Error(metodo === "GET" ? `${metodo} ${semQuery}: sem resposta (${String(e?.message ?? e).slice(0, 100)})`
        : `não sei se ${metodo} ${semQuery} foi feito (a conexão caiu no meio): confira no chamado`);
    }
    const t = await r.text();
    if (r.status === 404 && metodo === "GET") return null;
    if (!r.ok) throw new Error(`${metodo} ${semQuery}: HTTP ${r.status} ${t.slice(0, 200)}`);
    return t ? JSON.parse(t) : null;
  };
}
