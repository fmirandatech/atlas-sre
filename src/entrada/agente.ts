/**
 * "Conecte o seu agente" (plano 7): o que a máquina já tem para a IA, a chave colada e o teste de conexão.
 * O Atlas nunca pede a senha da conta: usa o login que o Claude Code guarda (~/.claude) ou a chave que o
 * operador colou (secrets.env, modo 600). A chave nunca volta numa resposta.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface EstadoAgente { via?: string; testado_em?: string; pulado?: boolean; boas_vindas?: number }
export interface Deteccao { claude: { login: boolean; chave: boolean }; estado: EstadoAgente; pronto: boolean }

const arqEstado = (cfg: string) => join(cfg, "agente.json");
function lerEstado(cfg: string): EstadoAgente { try { return JSON.parse(readFileSync(arqEstado(cfg), "utf8")); } catch { return {}; } }

export function marcarAgente(cfg: string, patch: EstadoAgente): EstadoAgente {
  const novo = { ...lerEstado(cfg), ...patch };
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  writeFileSync(arqEstado(cfg), JSON.stringify(novo, null, 2), { mode: 0o600 });
  return novo;
}

const linhas = (arq: string) => (existsSync(arq) ? readFileSync(arq, "utf8").split("\n") : []);

export function detectarAgente(home: string, cfg: string): Deteccao {
  const estado = lerEstado(cfg);
  const login = existsSync(join(home, ".claude", ".credentials.json"));
  const chave = linhas(join(cfg, "secrets.env")).some((l) => /^ANTHROPIC_API_KEY=\S+/.test(l));
  return { claude: { login, chave }, estado, pronto: !!estado.testado_em };
}

/** Grava (ou troca) a ANTHROPIC_API_KEY no secrets.env, modo 600, sem tocar nas outras linhas. */
export function salvarChave(cfg: string, chave: string): void {
  const k = String(chave ?? "").trim();
  if (!/^[A-Za-z0-9_\-]{10,300}$/.test(k)) throw new Error("a chave não parece uma chave da API (letras, números, hífen; sem espaços)");
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  const arq = join(cfg, "secrets.env");
  const resto = linhas(arq).filter((l) => !/^ANTHROPIC_API_KEY=/.test(l));
  while (resto.length && resto[resto.length - 1] === "") resto.pop();
  const tmp = `${arq}.tmp-${process.pid}`;
  writeFileSync(tmp, [...resto, `ANTHROPIC_API_KEY=${k}`, ""].join("\n"), { mode: 0o600 });
  renameSync(tmp, arq);
  chmodSync(arq, 0o600);
}

/** Uma chamada mínima pelo mesmo SDK das missões (modelo rápido, uma resposta). */
export async function testarConexao(home: string, cfg: string): Promise<{ ok: boolean; mensagem: string }> {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  const chave = linhas(join(cfg, "secrets.env")).find((l) => l.startsWith("ANTHROPIC_API_KEY="))?.slice("ANTHROPIC_API_KEY=".length);
  const env: Record<string, string> = { PATH: process.env.PATH ?? "", HOME: home, ...(chave ? { ANTHROPIC_API_KEY: chave } : {}) };
  const ctl = new AbortController();
  const prazo = setTimeout(() => ctl.abort(), 60_000);
  try {
    let texto = "", erro = "";
    for await (const m of query({ prompt: "Responda só com a palavra: pronto", options: { model: "haiku", maxTurns: 1, tools: [], settingSources: [], env, abortController: ctl, permissionMode: "dontAsk" } as any })) {
      if ((m as any).type === "assistant") texto += ((m as any).message?.content ?? []).map((b: any) => b.text ?? "").join("");
      if ((m as any).type === "result" && (m as any).is_error) erro = String((m as any).result ?? (m as any).subtype ?? "erro");
    }
    if (erro || !texto.trim()) return { ok: false, mensagem: erro ? `a IA respondeu com erro: ${erro.slice(0, 200)}` : "a IA não respondeu" };
    return { ok: true, mensagem: "a IA respondeu: a conexão funciona" };
  } catch (e: any) {
    const m = String(e?.message ?? e);
    return { ok: false, mensagem: /auth|login|api key|401|credential/i.test(m) ? "sem login: faça o login do Claude Code ou cole uma chave da API" : `não consegui falar com a IA: ${m.slice(0, 200)}` };
  } finally { clearTimeout(prazo); }
}
