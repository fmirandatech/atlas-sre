/**
 * Integrações do pacote pelo portão. A IA da missão nunca fala direto com um MCP do pacote nem roda
 * uma CLI por conta própria: o MCP do Atlas sobe os servidores do .mcp.json da PASTA do pacote,
 * reexpõe cada ferramenta como mcp__atlas__<servidor>__<ferramenta> e classifica: leitura passa,
 * escrita vai ao portão. Ferramenta sem classificação conta como escrita.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

export type Tipo = "leitura" | "escrita";
export type CfgIntegracoes = Record<string, { leitura?: string[]; escrita?: string[] }>;

export const CLIS_PADRAO = ["gh", "glab", "kubectl", "aws", "az", "gcloud", "terraform", "helm"];

/** O .atlas/pacote.yaml vence; depois a anotação readOnlyHint do servidor; o resto é escrita. */
export function classificarFerramenta(servidor: string, f: { name: string; annotations?: { readOnlyHint?: boolean } }, cfg: CfgIntegracoes): Tipo {
  const c = cfg[servidor];
  if (c?.escrita?.includes(f.name)) return "escrita";
  if (c?.leitura?.includes(f.name)) return "leitura";
  return f.annotations?.readOnlyHint === true ? "leitura" : "escrita";
}

const limpo = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]/g, "_");

/** mcp__atlas__<servidor>__<ferramenta>, só [a-z0-9_]; acima de 64 caracteres: null. */
export function nomeReexposto(servidor: string, ferramenta: string): string | null {
  const n = `mcp__atlas__${limpo(servidor)}__${limpo(ferramenta)}`;
  return n.length <= 64 ? n : null;
}

/** Classificação das integrações e CLIs permitidas, do .atlas/pacote.yaml da pasta. */
export function lerConfigIntegracoes(pasta: string): { integracoes: CfgIntegracoes; clis: string[] } {
  const arq = join(pasta, ".atlas", "pacote.yaml");
  const d = existsSync(arq) ? parseYaml(readFileSync(arq, "utf8")) ?? {} : {};
  const integracoes: CfgIntegracoes = d.integracoes && typeof d.integracoes === "object" ? d.integracoes : {};
  const clis = Array.isArray(d.clis) ? d.clis.map(String) : CLIS_PADRAO;
  return { integracoes, clis };
}

const PROIBIDOS = /[|;&$`<>\n]/;

// Flags que trocam a credencial ou o destino da CLI: com elas a missão sairia do que o pacote declarou.
const FLAGS_DE_CREDENCIAL = /^(--kubeconfig|--server|-s|--token|--as|--as-group|--as-uid|--username|--password|--certificate-authority|--client-certificate|--client-key|--insecure-skip-tls-verify|--kube-apiserver|--kube-token|--kube-as-user|--kube-as-group|--kube-ca-file|--kube-insecure-skip-tls-verify|--endpoint-url|--no-verify-ssl|--ca-bundle|--access-token-file|--impersonate-service-account)(=.*)?$/;
// A credencial de cada CLI vem do pacote (.mise.toml); sem ela a CLI cairia na configuração do HOME, que é de todos os pacotes.
export const CREDENCIAL_DO_PACOTE: Record<string, string> = {
  kubectl: "KUBECONFIG", helm: "KUBECONFIG", aws: "AWS_CONFIG_FILE", az: "AZURE_CONFIG_DIR",
  gcloud: "CLOUDSDK_CONFIG", gh: "GH_CONFIG_DIR", glab: "GLAB_CONFIG_DIR",
};

/**
 * Motivo da recusa de um executar_cli, ou null: só programa da lista, sem caminho, sem sintaxe de shell,
 * sem flag que troque credencial ou destino e, com o ambiente dado, só com a credencial declarada pelo pacote.
 */
export function validarCli(programa: string, argumentos: string[], permitidos: string[], env?: Record<string, string>): string | null {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(programa)) return `"${programa}" não é o nome de um programa (sem caminho)`;
  if (!permitidos.includes(programa)) return `"${programa}" não está na lista de CLIs do pacote (${permitidos.join(", ")})`;
  const ruim = argumentos.find((a) => PROIBIDOS.test(String(a)));
  if (ruim !== undefined) return `argumento com sintaxe de shell recusado: ${JSON.stringify(ruim).slice(0, 80)}`;
  const flag = argumentos.find((a) => FLAGS_DE_CREDENCIAL.test(String(a)));
  if (flag !== undefined) return `a flag ${String(flag).split("=")[0]} troca a credencial ou o destino da CLI; a CLI usa só o que o pacote declara`;
  const exigida = CREDENCIAL_DO_PACOTE[programa];
  if (env && exigida && !env[exigida]) return `o pacote não declara ${exigida} no .mise.toml da pasta; sem isso o ${programa} usaria a configuração do HOME, que não é só deste pacote`;
  return null;
}

const DESTRUTIVOS = new Set(["delete", "destroy", "uninstall", "drain", "rm", "rb", "purge", "remove"]);

/** Motivo para negar (destrutivo) um executar_cli, ou null. Olha os subcomandos, não os valores de flag. */
export function destrutivoCli(programa: string, argumentos: string[]): string | null {
  const a = argumentos.map(String);
  const posicionais = a.filter((x, i) => !x.startsWith("-") && !(i > 0 && /^-{1,2}[a-z][a-z-]*$/i.test(a[i - 1]) && !a[i - 1].includes("=") && /^-(n|l|o|c|f)$|^--(namespace|selector|output|context|region|profile|kube-context|repo|hostname|instance-ids)$/.test(a[i - 1]))).slice(0, 3);
  const sub = posicionais.find((x) => DESTRUTIVOS.has(x) || /^(delete|terminate|deregister|destroy)-/.test(x));
  if (sub) return `"${sub}" apaga ou destrói: negado pelo portão`;
  if (a.includes("-destroy")) return "apply -destroy destrói: negado pelo portão";
  const metodo = a.findIndex((x) => /^(-X|--method)$/.test(x));
  if ((metodo >= 0 && /^delete$/i.test(a[metodo + 1] ?? "")) || a.some((x) => /^(-X|--method)=?delete$/i.test(x))) return "requisição DELETE: negada pelo portão";
  if (posicionais.some((x) => x === "plugin" || x === "plugins" || x === "extension" || x === "ext")) return "instalar ou mexer em plugin e extensão da CLI roda código de fora: negado pelo portão";
  void programa;
  return null;
}

/** Alvo do portão de um executar_cli: um por pacote e por programa (o primeiro acesso a cada CLI pede). */
export function alvoDaCli(pacote: string, programa: string): string {
  const limpoAlvo = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, "-");
  const p = limpoAlvo(programa).slice(0, 10);
  return `LOCAL-${limpoAlvo(pacote).slice(0, 30 - 7 - p.length)}-${p}`.replace(/-+/g, "-");
}

/** ${VAR} e ${VAR:-padrão}, como a CLI faz no .mcp.json, mas só contra o ambiente dado (o do pacote). */
export function expandirVariaveis(texto: string, env: Record<string, string>): string {
  return texto.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, k: string, padrao?: string) => env[k] ?? padrao ?? "");
}

export interface Integracao {
  servidor: string; ferramenta: string; nome: string; tipo: Tipo; descricao: string;
  schema: { properties?: Record<string, unknown>; required?: string[] };
  chamar(args: unknown): Promise<{ texto: string; erro: boolean }>;
  fechar(): Promise<void>;
}

/**
 * Sobe os servidores do .mcp.json da pasta do pacote, com o ambiente limpo dele, e lista as ferramentas.
 * Prazos: `timeoutMs` vale para as duas etapas (10 s se não vier). Os testes podem separar a subida
 * (`prazoConexaoMs`: abrir o processo e responder ao initialize, o que pesa com a máquina carregada)
 * da listagem (`prazoListaMs`: o servidor já está de pé e só responde ao tools/list).
 */
export async function conectarIntegracoes(pasta: string, opts: { timeoutMs?: number; prazoConexaoMs?: number; prazoListaMs?: number } = {}): Promise<Integracao[]> {
  const arq = join(pasta, ".mcp.json");
  if (!existsSync(arq)) return [];
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const { ambienteDaIA } = await import("../core/motores/ambiente.ts");
  const servidores: Record<string, any> = JSON.parse(readFileSync(arq, "utf8")).mcpServers ?? {};
  const { integracoes: cfg } = lerConfigIntegracoes(pasta);
  const prazoConexao = opts.prazoConexaoMs ?? opts.timeoutMs ?? 10000;
  const prazoLista = opts.prazoListaMs ?? opts.timeoutMs ?? 10000;
  const comPrazo = <T>(p: Promise<T>, o_que: string, timeout: number): Promise<T> => {
    let relogio: NodeJS.Timeout | undefined;
    return Promise.race([p, new Promise<never>((_, rej) => { relogio = setTimeout(() => rej(new Error(`${o_que} não respondeu em ${timeout} ms`)), timeout); })])
      .finally(() => clearTimeout(relogio));
  };
  // Cada servidor sobe em paralelo; quem falha ou trava (no connect ou no tools/list) fica de fora com aviso.
  const porServidor = await Promise.all(Object.entries(servidores).map(async ([servidor, def]) => {
    const cliente = new Client({ name: "atlas", version: "1.0.0" });
    try {
      const doPacote = ambienteDaIA(pasta, {});
      const x = (v: unknown) => expandirVariaveis(String(v), doPacote);
      const envDoServidor = Object.fromEntries(Object.entries(def.env ?? {}).map(([k, v]) => [k, x(v)]));
      const transporte = def.url
        ? new StreamableHTTPClientTransport(new URL(x(def.url)), { requestInit: { headers: Object.fromEntries(Object.entries(def.headers ?? {}).map(([k, v]) => [k, x(v)])) } })
        : new StdioClientTransport({ command: x(def.command), args: (def.args ?? []).map(x), cwd: pasta, env: { ...doPacote, ...envDoServidor }, stderr: "ignore" });
      await comPrazo(cliente.connect(transporte), "connect", prazoConexao);
      const { tools } = await comPrazo(cliente.listTools(), "tools/list", prazoLista);
      return { servidor, cliente, tools };
    } catch (e: any) {
      console.error(`integração ${servidor} fora: ${String(e?.message ?? e).slice(0, 200)}`);
      await cliente.close().catch(() => {});
      return null;
    }
  }));
  const out: Integracao[] = [];
  const usados = new Set<string>();
  for (const s of porServidor) {
    if (!s) continue;
    const { servidor, cliente, tools } = s;
    for (const f of tools) {
      const nome = nomeReexposto(servidor, f.name);
      if (!nome || usados.has(nome)) { console.error(`integração ${servidor}: ferramenta ${f.name} ignorada (nome longo ou repetido)`); continue; }
      usados.add(nome);
      out.push({
        servidor, ferramenta: f.name, nome, tipo: classificarFerramenta(servidor, f as any, cfg),
        descricao: f.description ?? f.name, schema: (f.inputSchema ?? {}) as any,
        chamar: async (args) => {
          const r: any = await cliente.callTool({ name: f.name, arguments: (args ?? {}) as Record<string, unknown> });
          const texto = (r.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
          return { texto, erro: r.isError === true };
        },
        fechar: async () => { await cliente.close().catch(() => {}); },
      });
    }
  }
  return out;
}
