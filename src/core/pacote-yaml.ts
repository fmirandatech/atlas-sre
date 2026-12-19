/**
 * O .atlas/pacote.yaml do pacote, editado por código sem perder os comentários nem a ordem (parseDocument)
 * e gravado de forma atômica (temporário e renomear). Uma função só, para a aba Integrações e o Imediato.
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { parse, parseDocument, Document } from "yaml";

const arquivo = (pasta: string) => join(pasta, ".atlas", "pacote.yaml");
const link = (x: string) => { try { return lstatSync(x).isSymbolicLink(); } catch { return false; } };
export const BOARDS = ["github", "gitlab", "jira", "linear", "nenhum"] as const;

export function lerPacoteYaml(pasta: string): any {
  try { const d = parse(readFileSync(arquivo(pasta), "utf8")); return d && typeof d === "object" ? d : {}; } catch { return {}; }
}

export function editarPacoteYaml(pasta: string, mudar: (doc: Document) => void): void {
  const dir = join(pasta, ".atlas"), arq = arquivo(pasta);
  if (link(dir) || link(arq)) throw new Error(`${link(dir) ? dir : arq} é um symlink; o Atlas só escreve dentro da própria pasta do pacote`);
  mkdirSync(dir, { recursive: true });
  const doc = existsSync(arq) ? parseDocument(readFileSync(arq, "utf8")) : new Document({});
  if (doc.errors.length) throw new Error(`o ${arq} tem erro de YAML; corrija antes: ${doc.errors[0].message}`);
  mudar(doc);
  // Nome aleatório e criação exclusiva (wx): um atalho plantado no repositório não é seguido.
  const tmp = `${arq}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(tmp, String(doc), { flag: "wx" });
  renameSync(tmp, arq);
}

/** Os MCPs desligados nas missões deste pacote (mcp.desligados). */
export function mcpDesligados(pasta: string): string[] {
  const l = lerPacoteYaml(pasta)?.mcp?.desligados;
  return Array.isArray(l) ? l.map(String).filter(Boolean) : [];
}

/** O board escolhido (board.tipo), se for um dos conhecidos. */
export function boardEscolhido(pasta: string): string | null {
  const t = String(lerPacoteYaml(pasta)?.board?.tipo ?? "");
  return (BOARDS as readonly string[]).includes(t) ? t : null;
}

/** Grava a lista de MCPs desligados; vazia, tira a seção (e o mcp, se ficar vazio). */
export function gravarDesligados(pasta: string, lista: string[]): void {
  editarPacoteYaml(pasta, (d) => {
    if (lista.length) d.setIn(["mcp", "desligados"], [...lista].sort());
    else { d.deleteIn(["mcp", "desligados"]); const m: any = d.get("mcp"); if (!m || (m.items && !m.items.length)) d.delete("mcp"); }
  });
}

/** Os MCPs do Claude Code da pessoa (usuário ou locais) liberados para as missões deste pacote (mcp.liberados). */
export function mcpLiberados(pasta: string): string[] {
  const l = lerPacoteYaml(pasta)?.mcp?.liberados;
  return Array.isArray(l) ? l.map(String).filter(Boolean) : [];
}

/** Grava a lista de liberados; vazia, tira a seção (e o mcp, se ficar vazio). */
export function gravarLiberados(pasta: string, lista: string[]): void {
  editarPacoteYaml(pasta, (d) => {
    if (lista.length) d.setIn(["mcp", "liberados"], [...lista].sort());
    else { d.deleteIn(["mcp", "liberados"]); const m: any = d.get("mcp"); if (!m || (m.items && !m.items.length)) d.delete("mcp"); }
  });
}
