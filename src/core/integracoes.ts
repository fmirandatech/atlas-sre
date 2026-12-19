/**
 * Integrações do pacote (plano 11): o repositório (gh/glab instalado e logado), o board, os MCPs que os
 * agentes do pacote recebem e o que o Atlas faz com eles. Mostra só nome, tipo, host e estado; nunca
 * token, variável de ambiente ou cabeçalho. Comandos com execFile e timeout, no ambiente do pacote.
 */
import { execFile } from "node:child_process";
import { nomeDoAgenteDaCasa } from "../temas/agente-casa.ts";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { provedorDaPasta } from "./repo/provedor.ts";

export type EstadoMcp = "conectado" | "precisa de login" | "falhou" | "conectando" | "desativado no Claude Code" | "não respondeu em 15 s" | "não verificado";

/** O estado depois da espera: quem ainda está conectando não respondeu a tempo. Pura. */
export const estadoFinalDoMcp = (status: string): EstadoMcp => (status === "pending" ? "não respondeu em 15 s" : estadoDoMcp(status));
export interface McpLido { nome: string; estado: EstadoMcp; erro?: string }

/** O motivo de uma falha, sem usuário e senha de url, sem os valores de query, até 200 caracteres. Pura. */
export function redigirErro(msg: string | null | undefined): string {
  return String(msg ?? "").replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, "$1").replace(/([?&][^=\s&]+=)[^\s&]+/g, "$1…").slice(0, 200);
}

/** Enquanto a verificação roda: os nomes já conhecidos, como "conectando". Pura. */
export function listaProvisoria(nomes: string[]) {
  return { verificado: false, verificando: true, itens: nomes.map((nome) => ({ nome, estado: "conectando" as EstadoMcp })) };
}

/** O estado que a mensagem init da missão dá a cada servidor MCP, no vocabulário do Atlas. Pura. */
export function estadoDoMcp(status: string): EstadoMcp {
  return status === "connected" ? "conectado" : status === "needs-auth" ? "precisa de login" : status === "failed" ? "falhou" : status === "pending" ? "conectando" : status === "disabled" ? "desativado no Claude Code" : "não verificado";
}

/** O prefixo das ferramentas de um MCP no harness (mcp__<nome com o que não é letra, número, _ ou - trocado por _>). Pura. */
export const prefixoDoMcp = (nome: string) => `mcp__${String(nome).replace(/[^a-zA-Z0-9_-]/g, "_")}`;

/** De onde vem o MCP. Pura. */
export function origemDoMcp(nome: string, f: { projeto: string[]; local: string[]; usuario: string[] }): string {
  if (nome.startsWith("claude.ai ")) return "claude.ai";
  if (nome.startsWith("plugin:")) return "plugin";
  if (f.projeto.includes(nome)) return "projeto";
  if (f.local.includes(nome)) return "local";
  if (f.usuario.includes(nome)) return "usuário";
  return "desconhecida";
}

/** Só o host de uma url (sem usuário, caminho ou query); de um comando, o programa. Pura. */
export function hostDe(alvo: string): string {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(String(alvo))) { try { return new URL(alvo).hostname; } catch { return ""; } }
  return alvoDoComando(alvo);
}

/** Só o programa de um comando (o primeiro pedaço, sem caminho): nunca os argumentos, onde pode haver chave. Pura. */
export function alvoDoComando(cmd: string): string {
  return (String(cmd ?? "").trim().split(/\s+/)[0] ?? "").split("/").pop() ?? "";
}

/** Onde o projeto pode organizar o trabalho, pelo que o pacote tem. Pura. */
export function candidatosDoBoard(o: { provedor: string | null; temChamados: boolean; mcps: string[] }): string[] {
  const c: string[] = [];
  if (o.provedor === "github" || o.provedor === "gitlab") c.push(o.provedor);
  if (o.temChamados || o.mcps.some((m) => /jira|atlassian/i.test(m))) c.push("jira");
  if (o.mcps.some((m) => /linear/i.test(m))) c.push("linear");
  return [...c, "nenhum"];
}

/** O board que vale: o escolhido; sem escolha, o do remoto, senão jira (com a seção chamados), senão nenhum. Pura. */
export function boardEfetivo(escolhido: string | null, o: { provedor: string | null; temChamados: boolean }): string {
  return escolhido ?? (o.provedor === "github" || o.provedor === "gitlab" ? o.provedor : o.temChamados ? "jira" : "nenhum");
}

/** O estado do gh/glab pelo resultado do `auth status`. Pura. */
export function estadoDoCli(e: any): "ok" | "ausente" | "sem login" | "não respondeu" {
  if (!e) return "ok";
  if (e.code === "ENOENT") return "ausente";
  return e.killed || e.code === "ETIMEDOUT" || e.signal === "SIGTERM" ? "não respondeu" : "sem login";
}

const rodar = (cmd: string, args: string[], cwd: string, env: Record<string, string>, ms: number) =>
  new Promise<{ saida: string; erro: any }>((ok) => execFile(cmd, args, { cwd, env, timeout: ms, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" },
    (erro, out, err) => ok({ saida: `${out}\n${err}`, erro: erro ? Object.assign(erro, { stderr: err }) : null })));

/** O repositório e o CLI dele, no ambiente do pacote. */
export async function cliDoPacote(pasta: string, env: Record<string, string>) {
  const r = provedorDaPasta(pasta);
  if (!r) return { provedor: null, url: null, cli: null, estado: null, como: "a pasta do pacote não tem um remoto do GitHub ou do GitLab" };
  const cli = r.provedor === "github" ? "gh" : "glab";
  const { erro } = await rodar(cli, r.provedor === "github" ? ["auth", "status"] : ["auth", "status", "--hostname", r.host], pasta, env, 20000);
  const estado = estadoDoCli(erro);
  const login = r.provedor === "github" ? "gh auth login" : `glab auth login --hostname ${r.host}`;
  return { provedor: r.provedor, url: r.url, host: r.host, cli, estado,
    como: estado === "não respondeu" ? `o ${cli} não respondeu a tempo; tente "verificar de novo"` : estado === "ausente" ? `peça ao ${nomeDoAgenteDaCasa()} (no pacote Atlas) para instalar o ${cli} (mise use -g ${cli}), ou instale pelo site oficial` : estado === "sem login" ? login : null, login };
}

/** Os nomes de MCP declarados em cada lugar, para dizer a origem (e servir de lista quando o `claude mcp list` falha). Só os nomes. */
export function fontesDeMcp(pasta: string, home = homedir()) {
  const chaves = (o: any) => (o && typeof o === "object" ? Object.keys(o) : []);
  let usuario: string[] = [], local: string[] = [], projeto: string[] = [];
  try { const c = JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")); usuario = chaves(c?.mcpServers); local = chaves(c?.projects?.[pasta]?.mcpServers); } catch { /* sem arquivo */ }
  try { projeto = chaves(JSON.parse(readFileSync(join(pasta, ".mcp.json"), "utf8"))?.mcpServers).filter((n) => n !== "atlas"); } catch { /* sem arquivo */ }
  return { usuario, local, projeto };
}

/** Onde cada MCP aponta, pelos arquivos de configuração: só o host da url ou o programa do comando, nunca o resto. */
export function alvosDeMcp(pasta: string, home = homedir()): Record<string, string> {
  const out: Record<string, string> = {};
  const juntar = (o: any) => { for (const [n, c] of Object.entries(o ?? {}) as any) out[n] = c?.url ? hostDe(String(c.url)) : alvoDoComando(String(c?.command ?? "")); };
  try { const c = JSON.parse(readFileSync(join(home, ".claude.json"), "utf8")); juntar(c?.mcpServers); juntar(c?.projects?.[pasta]?.mcpServers); } catch { /* sem arquivo */ }
  try { juntar(JSON.parse(readFileSync(join(pasta, ".mcp.json"), "utf8"))?.mcpServers); } catch { /* sem arquivo */ }
  return out;
}

const cache = new Map<string, { em: number; itens: McpLido[]; verificado: boolean }>();
export const esquecerMcps = (pasta: string) => cache.delete(pasta);

const emCurso = new Map<string, Promise<{ itens: McpLido[]; verificado: boolean }>>();

/**
 * Os MCPs que uma missão deste pacote recebe e o estado de cada um. Com as mesmas opções da missão
 * (modo estrito: só os do projeto, passados em mcpServers) e sem mandar nenhuma mensagem: uma entrada
 * que nunca chega e o mcpServerStatus() do SDK, depois abort. Cache de 5 min e uma verificação por vez.
 * Falhando, a lista sai do .mcp.json, como "não verificado".
 */
export function mcpsDoPacote(pasta: string, env: Record<string, string>, mcpDoProjeto: Record<string, any>, atualizar = false): Promise<{ itens: McpLido[]; verificado: boolean }> {
  const c = cache.get(pasta);
  if (c && !atualizar && Date.now() - c.em < 300000) return Promise.resolve(c);
  if (emCurso.has(pasta)) return emCurso.get(pasta)!;
  const p = (async () => {
    let itens: McpLido[] = [], verificado = false;
    // Uma sondagem: o claude com as opções da missão, sem mandar mensagem, até 60 s.
    const sondar = async (): Promise<McpLido[]> => {
      const ctl = new AbortController();
      const prazo = setTimeout(() => ctl.abort(), 60000);
      try {
        const { query } = await import("@anthropic-ai/claude-agent-sdk");
        async function* nenhumaMensagem(): AsyncGenerator<any> { await new Promise((ok) => ctl.signal.addEventListener("abort", ok)); }
        const q: any = query({ prompt: nenhumaMensagem(), options: { cwd: pasta, env, settingSources: ["user", "project", "local"], mcpServers: mcpDoProjeto, strictMcpConfig: true, permissionMode: "plan", abortController: ctl } as any });
        const desistir = new Promise<never>((_, falha) => ctl.signal.addEventListener("abort", () => falha(new Error("prazo"))));
        // Espera os que ainda estão conectando (até 15 s), para o estado ser o de verdade.
        let st: any[] = [];
        for (let i = 0; i < 15; i++) {
          st = await Promise.race([q.mcpServerStatus(), desistir]);
          if (!st.some((x: any) => x.status === "pending")) break;
          await new Promise((ok) => setTimeout(ok, 1000));
        }
        return (st as any[]).map((x) => ({ nome: String(x.name), estado: estadoFinalDoMcp(String(x.status)), ...(x.error ? { erro: redigirErro(String(x.error)) } : {}) }));
      } finally { clearTimeout(prazo); ctl.abort(); }
    };
    try { itens = await comNovaTentativa(sondar); verificado = true; } catch { /* sem o SDK, sem login ou prazo: cai para o .mcp.json */ }
    if (!verificado) itens = Object.keys(mcpDoProjeto).map((nome) => ({ nome, estado: "não verificado" as const }));
    const r = { em: Date.now(), itens, verificado };
    cache.set(pasta, r);
    return r;
  })().finally(() => emCurso.delete(pasta));
  emCurso.set(pasta, p);
  return p;
}

/** O PATH com os shims do mise (o gh/glab instalado com `mise use -g` é achado sem reiniciar o Atlas). Pura. */
export function pathComShims(path: string, home = homedir(), existe = existsSync): string {
  const shims = join(home, ".local", "share", "mise", "shims");
  return existe(shims) && !path.split(":").includes(shims) ? `${path}:${shims}` : path;
}

/** As estações que passam a depender de fonte (plano 11): Frota, Alertas, Executor; e a Esteira também pelo repositório. Pura. */
export function recursosDasEstacoes(o: { estacoes: number; acoes: number; acoesExternas: boolean; recursos: string[]; repositorio: { provedor: string } | null }): string[] {
  return [
    ...(o.estacoes > 0 ? ["frota"] : []),
    ...(o.recursos.some((r) => r === "grafana" || r === "casos") ? ["alertas"] : []),
    ...(o.acoes > 0 || o.acoesExternas ? ["executor"] : []),
    ...(o.repositorio?.provedor ? ["esteira"] : []),
  ];
}

/** A configuração dos MCPs do usuário e dos locais desta pasta (o local vence), para repassar os liberados à missão. Não sai na tela. */
export function configsDoUsuario(pasta: string, home = homedir()): Record<string, any> {
  try {
    const c = JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"));
    return { ...(c?.mcpServers ?? {}), ...(c?.projects?.[pasta]?.mcpServers ?? {}) };
  } catch { return {}; }
}

/** Os liberados deste pacote que existem no Claude Code da pessoa, com a configuração. */
export function liberadosDoPacote(pasta: string, liberados: string[], home = homedir()): Record<string, any> {
  const todos = configsDoUsuario(pasta, home);
  return Object.fromEntries(liberados.filter((n) => n !== "atlas" && todos[n]).map((n) => [n, todos[n]]));
}

/** Se já há verificação pronta e recente para a pasta (sem esperar nada). */
export const mcpsProntos = (pasta: string) => { const c = cache.get(pasta); return c && Date.now() - c.em < 300000 ? c : null; };

/** A sessão de terminal para o login dos MCPs: o claude na pasta do pacote, já aberto no /mcp. Pura. */
export function sessaoDoLogin(pasta: string) {
  // O pacote no nome da aba: o Herdr reaproveita aba pelo nome, e cada pacote tem a sua.
  return { cmd: `cd '${pasta.replace(/'/g, `'\\''`)}' && claude '/mcp'`, cwd: pasta, titulo: `login dos MCPs · ${pasta.split("/").filter(Boolean).pop() ?? "pacote"}`, sessao: "", argv: ["claude", "/mcp"] };
}

/** Se a tela pode receber o resultado guardado: não quando pediram de novo, nem enquanto uma verificação nova roda. Pura. */
export const usarCacheDeMcps = (o: { atualizar: boolean; emCurso: boolean; temCache: boolean }) => o.temCache && !o.atualizar && !o.emCurso;

/** Se há uma verificação de MCPs rodando agora para a pasta. */
export const verificandoMcps = (pasta: string) => emCurso.has(pasta);

/**
 * A primeira conexão depois de um tempo parado pode falhar enquanto a credencial guardada se renova
 * (a sessão SSO da AWS, o token OAuth). Com algum servidor em "falhou" ou "precisa de login", tenta
 * uma vez de novo; se a segunda não sair, vale a primeira.
 */
export async function comNovaTentativa(sondar: () => Promise<McpLido[]>): Promise<McpLido[]> {
  const a = await sondar();
  if (!a.some((x) => x.estado === "falhou" || x.estado === "precisa de login")) return a;
  try { return await sondar(); } catch { return a; }
}
