/**
 * Vault do pacote (bloco `vault:` do .atlas/pacote.yaml): saber se um segredo existe (só os NOMES das
 * chaves, nunca os valores) e criar o segredo vazio com as chaves iniciais do ambiente, só onde não
 * existe (cas=0, nunca sobrescreve). O token vem de um arquivo do pacote e só vai ao endereço dele.
 */
import { readFileSync, existsSync } from "node:fs";
import { z } from "zod";
import type { AcaoExterna, ContextoAcao } from "../pacote.ts";
import { lerYamlDoPacote, validarVariaveis } from "./mapa.ts";

export interface MapaVault {
  credencial: { arquivo: string; endereco: string; token: string };
  dados: string; metadados: string; ambientes: string[];
  variaveis: Record<string, string>; chaves_iniciais: Record<string, Record<string, string>>;
}

export function lerMapaVault(pasta: string): MapaVault | null {
  const v = lerYamlDoPacote(pasta).vault;
  if (!v) return null;
  const erro = (m: string): never => { throw new Error(`.atlas/pacote.yaml: vault: ${m}`); };
  const cr = v.credencial ?? {};
  const arquivo = String(cr.arquivo ?? "").replace(/^~(?=\/)/, process.env.HOME ?? "");
  if (!arquivo.startsWith("/") || /\/\.config\/atlas\//.test(arquivo)) erro("credencial.arquivo precisa ser um caminho absoluto fora de ~/.config/atlas");
  for (const k of ["endereco", "token"]) if (!/^[A-Z_][A-Z0-9_]*$/.test(String(cr[k] ?? ""))) erro(`credencial.${k} precisa ser o NOME da variável no arquivo`);
  for (const [k, seg] of [["dados", "/data/"], ["metadados", "/metadata/"]]) {
    if (typeof v[k] !== "string" || !v[k].includes("{ambiente}") || !v[k].includes(seg) || v[k].includes("..")) erro(`${k} precisa ser um modelo de path do KV v2 com {ambiente} e ${seg}`);
  }
  const ambientes = (Array.isArray(v.ambientes) ? v.ambientes : []).map(String);
  if (!ambientes.length || ambientes.some((a: string) => !/^[a-z0-9_-]{1,30}$/.test(a))) erro("ambientes inválidos");
  const variaveis: Record<string, string> = {};
  for (const [k, re] of Object.entries(v.variaveis ?? {})) {
    if (!/^[a-z_][a-z0-9_]{0,30}$/.test(k) || k === "ambiente") erro(`variável inválida: ${k}`);
    try { new RegExp(String(re)); } catch { erro(`variaveis.${k} não é um regex válido`); }
    variaveis[k] = String(re);
  }
  const chaves_iniciais: Record<string, Record<string, string>> = {};
  for (const a of ambientes) chaves_iniciais[a] = Object.fromEntries(Object.entries(v.chaves_iniciais?.[a] ?? {}).map(([k, x]) => [k, String(x)]));
  return { credencial: { arquivo, endereco: String(cr.endereco), token: String(cr.token) }, dados: v.dados, metadados: v.metadados, ambientes, variaveis, chaves_iniciais };
}

/** Lê KEY=valor e `export KEY="valor"` (o formato dos secrets.env de shell). */
function lerEnv(arquivo: string): Record<string, string> {
  if (!existsSync(arquivo)) return {};
  const out: Record<string, string> = {};
  for (const l of readFileSync(arquivo, "utf8").split("\n")) {
    const m = l.match(/^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

function validar(m: MapaVault, recebidas: Record<string, unknown> | undefined) {
  const vars = validarVariaveis(m.variaveis, recebidas);
  // Piso do núcleo, além do regex do pacote: um segmento de path simples (nada de %, ?, #, /, espaço ou ..).
  for (const [k, x] of Object.entries(vars)) if (!/^[a-z0-9][a-z0-9_.-]{0,79}$/.test(x) || x.includes("..")) throw new Error(`variável ${k} fora do formato de segmento de path (minúsculas, números, _ . -)`);
  return vars;
}
const path = (modelo: string, ambiente: string, vars: Record<string, string>) => modelo.replace(/\{([a-z_]+)\}/g, (s, k) => (k === "ambiente" ? ambiente : vars[k] ?? s));
const nome = (m: MapaVault, amb: string, vars: Record<string, string>) => path(m.dados, amb, vars).replace("/data/", "/");

async function vault(m: MapaVault, metodo: "GET" | "POST", caminho: string, corpo?: unknown): Promise<{ status: number; json: any }> {
  const env = lerEnv(m.credencial.arquivo);
  const addr = (env[m.credencial.endereco] ?? "").replace(/\/+$/, ""), token = env[m.credencial.token] ?? "";
  if (!addr || !token) throw new Error(`a credencial do Vault não está em ${m.credencial.arquivo}`);
  let r: Response;
  try {
    r = await fetch(`${addr}/v1/${caminho}`, { method: metodo, signal: AbortSignal.timeout(20_000), redirect: "error",
      headers: { "X-Vault-Token": token, ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  } catch (e: any) {
    throw new Error(metodo === "GET" ? `Vault sem resposta (${String(e?.message ?? e).slice(0, 80)})` : `não sei se o Vault gravou ${caminho} (a conexão caiu no meio): confira`);
  }
  const t = await r.text();
  let json: any = null; try { json = t ? JSON.parse(t) : null; } catch { /* corpo não JSON */ }
  return { status: r.status, json };
}

/** Existe? E quais CHAVES (nunca os valores). */
export async function vaultExiste(m: MapaVault, ambiente: string, recebidas: Record<string, unknown>) {
  const vars = validar(m, recebidas);
  if (!m.ambientes.includes(ambiente)) throw new Error(`ambiente desconhecido: ${ambiente} (${m.ambientes.join(", ")})`);
  const p = nome(m, ambiente, vars);
  const meta = await vault(m, "GET", path(m.metadados, ambiente, vars));
  if (meta.status === 404) return { path: p, existe: false, chaves: [] as string[] };
  if (meta.status >= 400) throw new Error(`Vault ${p}: HTTP ${meta.status}`);
  // Para listar os NOMES das chaves o Vault só oferece a leitura do segredo: os valores não saem desta função.
  const d = await vault(m, "GET", path(m.dados, ambiente, vars));
  if (d.status >= 400) return { path: p, existe: true, chaves: [] as string[], aviso: `sem permissão para listar as chaves (HTTP ${d.status})` };
  return { path: p, existe: true, chaves: Object.keys(d.json?.data?.data ?? {}) };
}

/** Só o metadata: decide se existe sem ler o segredo. */
async function existe(m: MapaVault, ambiente: string, vars: Record<string, string>): Promise<boolean> {
  const meta = await vault(m, "GET", path(m.metadados, ambiente, vars));
  if (meta.status === 404) return false;
  if (meta.status >= 400) throw new Error(`Vault ${nome(m, ambiente, vars)}: HTTP ${meta.status}`);
  return true;
}

export interface DepsVault { mapa: MapaVault; conferirDono: (ctx: ContextoAcao) => Promise<string> }

export function acaoCriarSegredo(deps: () => Promise<DepsVault>): AcaoExterna {
  return {
    nome: "vault_criar_segredo",
    entrega: "segredo criado no Vault",
    descricao: "Cria no Vault o segredo do app em cada ambiente do pacote, só onde ainda não existe (nunca sobrescreve), com as chaves iniciais do ambiente. As credenciais reais a squad cadastra depois. Use vault_existe antes.",
    schema: { variaveis: z.record(z.string()).describe("as variáveis do path que o pacote declara (ex.: dominio, app)") },
    async planejar(e, ctx) {
      const { mapa: m, conferirDono } = await deps();
      const vars = validar(m, e.variaveis);
      const aviso = await conferirDono(ctx);
      const faltam: string[] = [], ja: string[] = [];
      for (const amb of m.ambientes) ((await existe(m, amb, vars)) ? ja : faltam).push(amb);
      const nomes = (xs: string[]) => xs.map((a) => nome(m, a, vars)).join(", ");
      if (!faltam.length) return { resumo: "", alvo: `Vault · ${nomes(m.ambientes)}`, chamadas: [], categoria: "vault-escrita", jaFeito: `já existem: ${nomes(ja)}`, dados: null };
      return {
        resumo: `Criar no Vault ${nomes(faltam)} com as chaves iniciais${ja.length ? ` (já existem: ${nomes(ja)})` : ""}${aviso}`,
        alvo: `Vault · ${nomes(faltam)}`,
        categoria: "vault-escrita",
        chamadas: faltam.map((a) => `POST /v1/${path(m.dados, a, vars)} {${Object.keys(m.chaves_iniciais[a] ?? {}).join(", ")}} cas=0 (só cria)`),
        dados: { vars, faltam },
      };
    },
    async executar(plano) {
      const { mapa: m } = await deps();
      const d: any = plano.dados;
      const criados: string[] = [];
      for (const amb of d.faltam as string[]) {
        const r = await vault(m, "POST", path(m.dados, amb, d.vars), { data: m.chaves_iniciais[amb] ?? {}, options: { cas: 0 } });
        if (r.status >= 400) throw new Error(`Vault ${nome(m, amb, d.vars)}: HTTP ${r.status}${criados.length ? ` (criados antes: ${criados.join(", ")})` : ""}`);
        criados.push(nome(m, amb, d.vars));
      }
      return { ok: true, mensagem: `Criados no Vault: ${criados.join(", ")}. A squad cadastra as credenciais.`, itens: criados };
    },
  };
}
