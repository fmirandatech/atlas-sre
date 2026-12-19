/**
 * O ambiente de todo processo de IA do Atlas (missão, chat, análise de esteira):
 *  - roda na pasta do pacote, onde a CLI acha o CLAUDE.md, as skills e os hooks dele;
 *  - ambiente limpo: do sistema só o básico (lista abaixo), mais o que o mise do pacote declara;
 *  - nada do Atlas (banco, pacote, token de assinatura) e nenhum agente SSH que o pacote não declare;
 *  - o CLAUDE.md pessoal do operador entra no prompt; o resto do ~/.claude (MCPs, hooks) não.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { config, INSTANCIA } from "../../config.ts";
import { atlasConfig } from "../configuracao.ts";
import { pathComShims } from "../integracoes.ts";

// O básico do sistema, mais proxy e certificados corporativos (atrás de um proxy corporativo a IA não sai sem eles).
const PERMITIDAS = new Set(["PATH", "HOME", "USER", "LOGNAME", "LANG", "TERM", "TZ",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "ALL_PROXY", "https_proxy", "http_proxy", "no_proxy", "all_proxy",
  "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE"]);
/** Nem o pacote faz passar: o ambiente do Atlas, o token da assinatura e opções que injetam código no node. */
const bloqueada = (k: string) => k.startsWith("ATLAS_") || k === "CLAUDE_CODE_OAUTH_TOKEN" || k === "NODE_OPTIONS";
const permitida = (k: string) => PERMITIDAS.has(k) || k.startsWith("LC_");

/** Lista de permissão do sistema, depois o pacote (pode trazer SSH_AUTH_SOCK, PATH), depois o extra. Pura. */
export function ambienteLimpo(base: Record<string, string | undefined>, doPacote: Record<string, string>, extra: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(base)) if (v !== undefined && permitida(k)) out[k] = v;
  const pacote = Object.fromEntries(Object.entries(doPacote).filter(([k]) => !bloqueada(k)));
  return { ...out, ...pacote, ...extra };
}

const ARQUIVOS_MISE = [".mise.toml", ".mise.local.toml", "mise.toml", ".tool-versions"];

/** O ambiente que o mise do pacote declara. Sem arquivo do mise: {}. Com arquivo e falha: erro que diz o que fazer. */
export function envDoMise(pasta: string): Record<string, string> {
  if (!ARQUIVOS_MISE.some((a) => existsSync(join(pasta, a)))) return {};
  try {
    // Só a config da pasta do pacote: nem a global do operador, nem a das pastas de cima.
    const env = { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? homedir(), MISE_GLOBAL_CONFIG_FILE: join(pasta, ".atlas", "sem-config-global-do-mise.toml"),
      MISE_CEILING_PATHS: dirname(pasta), ...(process.env.MISE_TRUSTED_CONFIG_PATHS ? { MISE_TRUSTED_CONFIG_PATHS: process.env.MISE_TRUSTED_CONFIG_PATHS } : {}) };
    const saida = execFileSync("mise", ["env", "--json", "-C", pasta], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000 });
    const d = JSON.parse(saida);
    return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, String(v)]));
  } catch (e: any) {
    throw new Error(motivoDoMise(String(e?.stderr || e?.message || e), pasta));
  }
}

/** O motivo legível de uma falha do mise na pasta do pacote. Pura. */
export function motivoDoMise(stderr: string, pasta: string): string {
  if (/not trusted/i.test(stderr)) {
    return `a pasta do pacote tem um .mise.toml que o mise ainda não marcou como confiável, e por isso a missão não começou. Se você confia nesta pasta, rode: mise trust ${pasta}`;
  }
  const linhas = stderr.trim().split("\n").map((l) => l.replace(/^mise ERROR\s*/, "").trim()).filter((l) => l && !/^Run with --verbose|^Version:/.test(l));
  return `o ambiente do pacote (mise) não carregou em ${pasta}: ${(linhas.at(-1) ?? "erro sem detalhe").slice(0, 200)}`;
}

/** Onde a missão roda: a pasta do pacote da instância; senão a do primeiro pacote de pasta; senão a raiz do Atlas. */
export function pastaDaMissao(): string {
  return INSTANCIA?.pasta ?? atlasConfig.pacotes.find((p) => p.pasta)?.pasta ?? config.root;
}

/** O CLAUDE.md pessoal do operador, para o fim do prompt de sistema. Ausente: "". */
export function contextoPessoal(caminho = join(homedir(), ".claude", "CLAUDE.md"), teto = 20000): string {
  if (!existsSync(caminho)) return "";
  let texto = "";
  try { texto = readFileSync(caminho, "utf8").trim(); } catch { return ""; }
  if (!texto) return "";
  const corpo = texto.length > teto ? `${texto.slice(0, teto)}\n[cortado: o CLAUDE.md pessoal passa de ${teto} caracteres]` : texto;
  return `\n\n## Preferências pessoais do operador (CLAUDE.md global)\n${corpo}`;
}

/** O ambiente completo de um processo de IA do Atlas na pasta dada. Nada que venha de um .env da pasta. */
export function ambienteDaIA(pasta: string, extra: Record<string, string>): Record<string, string> {
  const env = ambienteLimpo(process.env, semVariaveisDoEnv(envDoMise(pasta), pasta), { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ...extra });
  // Os shims do mise no fim do PATH: um gh/glab instalado com `mise use -g` depois de o Atlas subir é achado.
  if (env.PATH) env.PATH = pathComShims(env.PATH);
  return env;
}

/**
 * Tira do ambiente toda variável declarada num .env da raiz da pasta do pacote (.env, .env.local,
 * .env.production...; .env.example e .env.sample não contam). O mise pode carregar o .env do projeto
 * (_.file), mas os segredos do projeto não entram nas missões. Pura (lê só os .env da raiz).
 */
export function semVariaveisDoEnv(env: Record<string, string>, pasta: string): Record<string, string> {
  const nomes = new Set<string>();
  let arquivos: string[] = [];
  try { arquivos = readdirSync(pasta).filter((a) => /^\.env(\..+)?$/.test(a) && !/^\.env\.(example|sample)$/.test(a)); } catch { return env; }
  for (const a of arquivos) {
    let texto = ""; try { texto = readFileSync(join(pasta, a), "utf8"); } catch { continue; }
    for (const l of texto.split("\n")) { const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l); if (m) nomes.add(m[1]); }
  }
  nomes.delete("PATH"); nomes.delete("HOME"); // o básico do processo nunca sai
  return Object.fromEntries(Object.entries(env).filter(([k]) => !nomes.has(k)));
}
