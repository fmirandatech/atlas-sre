/**
 * Mapa do time de demanda (bloco `demanda:` e `vault:` do .atlas/pacote.yaml): as regras do cliente
 * para criar projeto a partir de um modelo e para criar segredo vazio no Vault. O núcleo faz a ação
 * (com portão); o pacote só declara.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

export interface MapaProjeto {
  provedor: string; nome: string; visibilidade: "private" | "internal" | "public"; ramo_padrao: string; ramos_extras: string[];
  arquivos: string[]; substituicoes: { arquivo: string; regex: string; valor: string }[];
  variaveis: Record<string, string>; readme: string | null; mensagem_commit: string; copiar_protecoes: boolean;
}
export interface MapaDemanda { projeto: MapaProjeto | null }

const RAMO = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;
const ARQ = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[^\0]{1,300}$/;

function regex(v: unknown, campo: string): string {
  const s = String(v ?? "");
  try { new RegExp(s); } catch { throw new Error(`.atlas/pacote.yaml: ${campo} não é um regex válido`); }
  if (!s) throw new Error(`.atlas/pacote.yaml: falta ${campo}`);
  return s;
}

export function lerYamlDoPacote(pasta: string): any {
  const arq = join(pasta, ".atlas", "pacote.yaml");
  return existsSync(arq) ? parseYaml(readFileSync(arq, "utf8")) ?? {} : {};
}

export function lerMapaDemanda(pasta: string): MapaDemanda | null {
  const d = lerYamlDoPacote(pasta).demanda;
  if (!d) return null;
  const p = d.projeto;
  if (!p) return { projeto: null };
  const erro = (m: string): never => { throw new Error(`.atlas/pacote.yaml: demanda.projeto: ${m}`); };
  if (typeof p.provedor !== "string" || !p.provedor) erro("falta provedor (o id do GitLab declarado na esteira)");
  const vis = String(p.visibilidade ?? "private");
  if (!["private", "internal", "public"].includes(vis)) erro("visibilidade é private, internal ou public");
  const ramo = String(p.ramo_padrao ?? "main");
  const extras = (Array.isArray(p.ramos_extras) ? p.ramos_extras : []).map(String);
  for (const r of [ramo, ...extras]) if (!RAMO.test(r)) erro(`ramo inválido: ${r}`);
  const arquivos = (Array.isArray(p.arquivos) ? p.arquivos : []).map(String);
  for (const a of arquivos) if (!ARQ.test(a)) erro(`arquivo inválido: ${a}`);
  const substituicoes = (Array.isArray(p.substituicoes) ? p.substituicoes : []).map((s: any, i: number) => ({
    arquivo: String(s?.arquivo ?? ""), regex: regex(s?.regex, `demanda.projeto.substituicoes[${i}].regex`), valor: String(s?.valor ?? ""),
  }));
  const variaveis: Record<string, string> = {};
  for (const [k, v] of Object.entries(p.variaveis ?? {})) {
    if (!/^[a-z_][a-z0-9_]{0,30}$/.test(k) || ["repo", "chamado", "missao"].includes(k)) erro(`nome de variável inválido: ${k}`);
    variaveis[k] = regex(v, `demanda.projeto.variaveis.${k}`);
  }
  return { projeto: {
    provedor: p.provedor, nome: regex(p.nome ?? "^[a-z0-9][a-z0-9-]{2,79}$", "demanda.projeto.nome"), visibilidade: vis as MapaProjeto["visibilidade"],
    ramo_padrao: ramo, ramos_extras: extras, arquivos, substituicoes, variaveis,
    readme: p.readme === undefined ? null : String(p.readme), mensagem_commit: String(p.mensagem_commit ?? "estrutura inicial (Atlas, missão {missao})"),
    copiar_protecoes: p.copiar_protecoes === true,
  } };
}

/** Variáveis da ação: exatamente as declaradas, cada uma no regex dela. Pura. */
export function validarVariaveis(declaradas: Record<string, string>, recebidas: Record<string, unknown> | undefined): Record<string, string> {
  const r = recebidas ?? {};
  const extra = Object.keys(r).find((k) => !(k in declaradas));
  if (extra) throw new Error(`variável não declarada pelo pacote: ${extra}`);
  const out: Record<string, string> = {};
  for (const [k, re] of Object.entries(declaradas)) {
    const v = String(r[k] ?? "");
    if (!new RegExp(`^(?:${re})$`).test(v) || /[\n\r\0]/.test(v)) throw new Error(`variável ${k} ausente ou fora do formato (${re})`);
    out[k] = v;
  }
  return out;
}
