/** Partes puras do programa atlas (src/cli/atlas.ts): endereço, configuração local, pacote da pasta. */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { homedir } from "node:os";

export interface ConfigTerminal { endereco: string; chave: string; conta: string; nome: string }
export const ENDERECO_PADRAO = "http://localhost:8780";
export const caminhoDaConfig = () => join(process.env.ATLAS_SEGREDOS_DIR || join(homedir(), ".config", "atlas"), "terminal.json");

/** O endereço da entrada: https em qualquer lugar; http só na própria máquina (a chave não viaja sem TLS). */
export function validarEndereco(v: unknown): string {
  const s = String(v ?? "").trim().replace(/\/+$/, "") || ENDERECO_PADRAO;
  if (/^https:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/.test(s)) return s;
  if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(s)) return s;
  throw new Error(`endereço não aceito: ${s}. Use o endereço https do Atlas (ex.: https://atlas.exemplo) ou, nesta máquina, http://localhost:8780`);
}

export function gravarConfig(arq: string, c: ConfigTerminal): void {
  mkdirSync(dirname(arq), { recursive: true, mode: 0o700 });
  const tmp = `${arq}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(c, null, 2) + "\n", { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, arq);
}

export function lerConfig(arq: string): ConfigTerminal | null {
  try {
    if (!existsSync(arq)) return null;
    const c = JSON.parse(readFileSync(arq, "utf8"));
    return typeof c?.chave === "string" && typeof c?.endereco === "string" ? c : null;
  } catch { return null; }
}

/** O pacote cuja pasta contém `pasta` (ou é ela). */
export function pacoteDaPasta(pasta: string, registro: { id: string; pasta: string }[]): string | null {
  const dentro = (p: string) => { const r = relative(resolve(p), resolve(pasta)); return r === "" || (!r.startsWith("..") && !isAbsolute(r)); };
  return registro.filter((p) => dentro(p.pasta)).sort((a, b) => b.pasta.length - a.pasta.length)[0]?.id ?? null;
}

/**
 * Com que nome registrar no Claude Code. Um servidor "atlas" que não é este programa (outra ferramenta usa o mesmo
 * nome) nunca é apagado: o nosso vira "atlas-sre". `saidaDoGet` é a saída de `claude mcp get atlas` (null se não há).
 */
export function nomeNoClaude(saidaDoGet: string | null, nossoComando: string): { nome: "atlas" | "atlas-sre"; trocar: boolean } {
  if (!saidaDoGet) return { nome: "atlas", trocar: false };
  const cmd = saidaDoGet.match(/Command:\s*(.+)/)?.[1]?.trim() ?? "", args = saidaDoGet.match(/Args:\s*(.+)/)?.[1]?.trim() ?? "";
  return `${cmd} ${args}`.trim() === nossoComando.trim() ? { nome: "atlas", trocar: true } : { nome: "atlas-sre", trocar: false };
}

export function recusarDentroDeMissao(env: Record<string, string | undefined>): string | null {
  return env.ATLAS_MISSAO_ID ? "o programa atlas não roda dentro de uma missão do Atlas: lá, o agente já tem o MCP da missão." : null;
}
