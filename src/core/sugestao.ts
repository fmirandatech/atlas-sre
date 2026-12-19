/**
 * Sugestão do .atlas/pacote.yaml a partir do que a pasta já tem: servidores do .mcp.json, as
 * credenciais de CLI que o .mise.toml declara, Terraform na raiz e o CLAUDE.md. A tela mostra a
 * sugestão e os avisos; o operador confirma antes de gravar.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { CREDENCIAL_DO_PACOTE } from "../mcp/integracoes.ts";
import { envDoMise } from "./motores/ambiente.ts";

export interface Sugestao { nome: string; descricao: string; integracoes: string[]; clis: string[]; avisos: string[]; existente: boolean; yaml: string }

const ARQUIVOS_MISE = [".mise.toml", ".mise.local.toml", "mise.toml", ".tool-versions"];

export function sugerirPacote(pasta: string): Sugestao {
  const avisos: string[] = [];
  let integracoes: string[] = [];
  const arqMcp = join(pasta, ".mcp.json");
  if (existsSync(arqMcp)) {
    try { integracoes = Object.keys(JSON.parse(readFileSync(arqMcp, "utf8")).mcpServers ?? {}); }
    catch { avisos.push("o .mcp.json da pasta não é um JSON válido: as integrações dele não vão subir"); }
  }
  let clis: string[] = [];
  if (!ARQUIVOS_MISE.some((a) => existsSync(join(pasta, a)))) {
    avisos.push("sem .mise.toml: as CLIs (kubectl, glab, aws…) não vão rodar até a pasta declarar as credenciais delas");
  } else {
    try {
      const env = envDoMise(pasta);
      clis = Object.entries(CREDENCIAL_DO_PACOTE).filter(([, v]) => env[v]).map(([k]) => k);
    } catch (e: any) { avisos.push(String(e.message ?? e)); }
  }
  try { if (readdirSync(pasta).some((a) => a.endsWith(".tf"))) clis.push("terraform"); } catch { /* sem leitura: segue */ }
  clis = [...new Set(clis)].sort();
  if (!existsSync(join(pasta, "CLAUDE.md"))) avisos.push("sem CLAUDE.md: a missão roda sem o contexto do pacote");

  const arqPacote = join(pasta, ".atlas", "pacote.yaml");
  const existente = existsSync(arqPacote);
  let atual: any = {};
  if (existente) {
    try { atual = parseYaml(readFileSync(arqPacote, "utf8")) ?? {}; }
    catch { avisos.push("o .atlas/pacote.yaml que já existe não é um YAML válido"); }
  }
  const nome = String(atual.nome ?? "").trim() || basename(pasta);
  const descricao = String(atual.descricao ?? "").trim();
  if (Array.isArray(atual.clis)) clis = atual.clis.map(String);
  const yaml = stringifyYaml({ nome, descricao, integracoes: atual.integracoes ?? {}, clis });
  return { nome, descricao, integracoes, clis, avisos, existente, yaml };
}

/** Grava o .atlas/pacote.yaml da pasta. Com arquivo existente e substituir=false, lança. */
export function escreverPacoteYaml(pasta: string, yaml: string, substituir: boolean): void {
  const dir = join(pasta, ".atlas");
  const arq = join(dir, "pacote.yaml");
  const link = (x: string) => { try { return lstatSync(x).isSymbolicLink(); } catch { return false; } };
  if (link(dir) || link(arq)) throw new Error(`${link(dir) ? dir : arq} é um symlink; o Atlas só escreve dentro da própria pasta do pacote`);
  if (existsSync(arq) && !substituir) throw new Error(`o ${arq} já existe; confirme a troca para substituir`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(arq, yaml);
}
