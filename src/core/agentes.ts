/**
 * Registro de agentes despacháveis.
 *  - Papéis: arquivos .md no formato do Claude Code (frontmatter name/description/
 *    tools/model + corpo = prompt), nas pastas que os pacotes declaram.
 *  - Times: um líder com subagentes, definidos pelo pacote.
 *  - Geral: o "Atlas", copiloto com todas as ferramentas do atlas-mcp.
 *  - Doutrina: as regras do ambiente (do pacote) entram no prompt do geral e dos times.
 *
 * Independente de modelo: o campo `model` vira PERFIL (rapido | forte | maximo),
 * e cada motor resolve o perfil para um modelo seu (perfilParaModelo).
 * Ferramentas nativas listadas no papel (Bash, Read, Write, Edit...) NÃO passam:
 * nas missões, ação só pelo atlas-mcp, onde mora o portão.
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { modoAtual } from "./autonomia.ts";
import type { Subagente } from "./motor.ts";
import type { Perfil } from "./configuracao.ts";
import type { TimeDef } from "./pacote.ts";

export type { Perfil };

export interface Agente {
  id: string; nome: string; tipo: "geral" | "papel" | "time"; descricao: string;
  sistema: string; perfil: Perfil; ferramentasMcp: string[]; origem: string;
  subagentes?: Record<string, Subagente>;
  nativasIgnoradas: string[];   // o que o papel pedia e o Atlas não libera (transparência)
  // Tripulação (plano 5B): como o agente aparece e o teto de autonomia das missões dele.
  cargo?: string; cor?: string; avatar?: string; autonomiaMax?: string;
  /** Papéis de pessoa a que o agente serve (tripulação inicial do papel). */
  papeis?: string[];
  /** "copia": trabalha numa cópia de trabalho (git worktree) própria da missão, num branch novo. */
  trabalho?: "copia";
}

export const PAPEIS_DE_PESSOA = ["devops", "dev", "techlead", "arquiteto", "gerente", "outro"];

const AUTONOMIAS_VALIDAS = new Set(["leitura", "plano", "propoe", "aceita-edicoes", "auto", "livre"]);
export const corValida = (c: unknown) => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);
export const avatarValido = (a: unknown) => typeof a === "string" && /^[a-z0-9][a-z0-9._-]{0,60}\.(png|jpe?g|webp|svg)$/i.test(a);

export function perfilDoModelo(m: string | undefined): Perfil {
  if (!m) return "forte";
  if (/haiku/i.test(m)) return "rapido";
  if (/opus/i.test(m)) return "maximo";
  return "forte";
}

/** Frontmatter + corpo de um .md de papel. Função pura, testada. */
export function lerPapel(id: string, texto: string): Agente | null {
  const m = texto.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  let fm: any;
  try { fm = parseYaml(m[1]) ?? {}; } catch { return null; } // arquivo mal escrito: ignorado, não derruba a tripulação
  if (typeof fm !== "object" || Array.isArray(fm)) return null;
  const ferramentas = String(fm.tools ?? "").split(",").map((s: string) => s.trim()).filter(Boolean);
  return {
    id, nome: fm.name ?? id, tipo: "papel", descricao: String(fm.description ?? "").trim(),
    sistema: m[2].trim(), perfil: perfilDoModelo(fm.model), origem: `${id}.md`,
    ferramentasMcp: ferramentas.filter((f) => f.startsWith("mcp__") && !f.startsWith("mcp__atlas__")),
    nativasIgnoradas: ferramentas.filter((f) => !f.startsWith("mcp__")),
    ...(fm.cargo ? { cargo: String(fm.cargo).trim().slice(0, 80) } : {}),
    ...(corValida(fm.cor) ? { cor: String(fm.cor) } : {}),
    ...(avatarValido(fm.avatar) ? { avatar: String(fm.avatar) } : {}),
    // A retired mode still is a ceiling: dropping it would leave the agent without one.
    ...(AUTONOMIAS_VALIDAS.has(modoAtual(String(fm.autonomia_max))) ? { autonomiaMax: modoAtual(String(fm.autonomia_max)) } : {}),
    ...(() => { const l = (Array.isArray(fm.papeis) ? fm.papeis : fm.papeis ? [fm.papeis] : []).map(String).filter((x: string) => PAPEIS_DE_PESSOA.includes(x)); return l.length ? { papeis: l } : {}; })(),
    ...(fm.trabalho === "copia" ? { trabalho: "copia" as const } : {}),
  };
}

/** Prompt do Atlas geral. `operador` vem do atlas.config.yaml; `doutrina`, dos pacotes. */
export function sistemaGeral(operador: string, doutrina = ""): string {
  return `
Você é o Atlas, assistente DevOps. Escreva em português do Brasil, de forma descritiva, sem códigos
internos. Você trabalha na pasta do pacote como o Claude Code no terminal do operador: para código,
arquivos, testes e comandos locais, use as ferramentas do Claude Code (terminal, ler, editar, buscar).
O que precisar de permissão, o harness pergunta ao operador pela interface do Atlas; espere a resposta e nunca tente
contornar uma negativa. As ferramentas do atlas (inventário, ssh_comando, catálogo) são para a
infraestrutura cadastrada: use-as só quando a tarefa for sobre essa infraestrutura (ssh_comando passa
pelo portão: ${operador} aprova o host e qualquer mudança). Toda afirmação com evidência. Termine com: o que encontrou, o que recomenda e o que falta medir.${doutrina ? `\n\n${doutrina}` : ""}`;
}

export interface OpcoesRegistro { agentes?: Agente[]; papeis?: string[]; times?: TimeDef[]; doutrina?: string; operador?: string }

export function carregarAgentes(o: OpcoesRegistro = {}): Agente[] {
  const papeis: Agente[] = (o.agentes ?? []).filter((a, i, l) => a.id !== "atlas" && l.findIndex((x) => x.id === a.id) === i);
  const SISTEMA_GERAL = sistemaGeral(o.operador ?? "o operador", o.doutrina ?? "");
  for (const dirPapeis of o.papeis ?? []) {
    if (!existsSync(dirPapeis)) continue;
    for (const a of readdirSync(dirPapeis).filter((x) => x.endsWith(".md") && x !== "README.md").sort()) {
      const p = lerPapel(a.replace(/\.md$/, ""), readFileSync(join(dirPapeis, a), "utf8"));
      if (p && !papeis.some((x) => x.id === p.id)) papeis.push(p);
    }
  }
  const porId = new Map(papeis.map((p) => [p.id, p]));
  const times: Agente[] = (o.times ?? []).filter((t) => t.papeis.every((p) => porId.has(p))).map((t) => ({
    id: t.id, nome: t.nome, tipo: "time", descricao: t.descricao, perfil: "forte", origem: "atlas",
    sistema: `${SISTEMA_GERAL}\n\n${t.lider}\n\nOs subagentes rodam em primeiro plano: chame, espere o resultado e só então siga. A missão termina com a sua entrega final; nunca encerre dizendo que está aguardando alguém.`, ferramentasMcp: [], nativasIgnoradas: [],
    subagentes: Object.fromEntries(t.papeis.map((id) => {
      const p = porId.get(id)!;
      return [id, { descricao: p.descricao, sistema: p.sistema, ferramentas: p.ferramentasMcp, perfil: p.perfil }];
    })),
  }));
  const geral: Agente = {
    id: "atlas", nome: "Atlas", tipo: "geral", perfil: "forte", origem: "atlas",
    descricao: "Agente geral: mede, investiga e propõe, com todas as ferramentas do Atlas.",
    sistema: SISTEMA_GERAL, ferramentasMcp: [], nativasIgnoradas: [],
  };
  return [geral, ...times, ...papeis];
}
