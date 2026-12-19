/**
 * Cadastro da esteira: squads apoiadas (com origens) e repositórios com papel.
 * Validação pura (testada) + gravação em atlas.squads / squad_origens / repositorios.
 */
import { q } from "../../db/client.ts";
import { PAPEIS, type Papel, type ProvedorCI, type ProvedorDef } from "./tipos.ts";
import { gitlab } from "./provedores/gitlab.ts";
import { github } from "./provedores/github.ts";

// ---- validação (pura) ------------------------------------------------------------------------

const RE_NOME = /^[^\n\r\u0000-\u001f]{2,60}$/;
/** grupo/subgrupo do GitLab ou org do GitHub: letras, números, . _ - e barras entre partes. */
const RE_CAMINHO = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*){0,9}$/;

export function normalizarCaminho(c: unknown): string {
  let s = String(c ?? "").trim();
  // Aceita a URL colada da barra do navegador: fica só o caminho.
  try { if (/^https?:\/\//i.test(s)) s = new URL(s).pathname; } catch { /* segue como veio */ }
  s = s.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").replace(/\/-\/.*$/, "");
  return s;
}

export interface SquadEntrada { nome: string; descricao: string | null }
export function validarSquad(b: any): SquadEntrada {
  const nome = String(b?.nome ?? "").trim();
  if (!RE_NOME.test(nome)) throw new Error("nome da squad: de 2 a 60 caracteres, uma linha");
  const descricao = String(b?.descricao ?? "").trim().slice(0, 300) || null;
  return { nome, descricao };
}

export interface OrigemEntrada { provedor: string; tipo: "grupo" | "org"; caminho: string; incluir_subgrupos: boolean }
export function validarOrigem(b: any, provedores: Array<Pick<ProvedorDef, "id" | "tipo">>): OrigemEntrada {
  const p = provedores.find((x) => x.id === b?.provedor);
  if (!p) throw new Error("provedor desconhecido");
  const caminho = normalizarCaminho(b?.caminho);
  if (!RE_CAMINHO.test(caminho)) throw new Error("caminho inválido: use o grupo (ex.: time-a/backend) ou a org");
  if (p.tipo === "github" && caminho.includes("/")) throw new Error("no GitHub a origem é só o nome da org");
  return { provedor: p.id, tipo: p.tipo === "github" ? "org" : "grupo", caminho, incluir_subgrupos: b?.incluir_subgrupos !== false };
}

export interface RepoEntrada { provedor: string; caminho: string; papel: Papel; descricao: string | null; vigiar: boolean }
export function validarRepositorio(b: any, provedores: Array<Pick<ProvedorDef, "id" | "tipo">>): RepoEntrada {
  const p = provedores.find((x) => x.id === b?.provedor);
  if (!p) throw new Error("provedor desconhecido");
  const caminho = normalizarCaminho(b?.caminho);
  if (!RE_CAMINHO.test(caminho) || !caminho.includes("/")) throw new Error("caminho do repositório: grupo/projeto (GitLab) ou dono/repo (GitHub)");
  if (p.tipo === "github" && caminho.split("/").length !== 2) throw new Error("no GitHub o repositório é dono/repo");
  const papel = String(b?.papel ?? "") as Papel;
  if (!(papel in PAPEIS)) throw new Error("papel desconhecido");
  const descricao = String(b?.descricao ?? "").trim().replace(/\s+/g, " ").slice(0, 300) || null;
  if (papel === "outro" && !descricao) throw new Error("para o papel \"outro\", descreva para que serve o repositório");
  return { provedor: p.id, caminho, papel, descricao, vigiar: b?.vigiar !== false };
}

/** Bloco curto que vai no pedido das missões: onde fica cada coisa da infra do operador. */
export function textoDoMapa(repos: Array<{ provedor: string; caminho: string; papel: string; descricao: string | null; ramo_padrao: string | null; url: string | null }>,
  squads: Array<{ nome: string; origens: string[] }>, nomeProvedor: (id: string) => string = (id) => id): string {
  if (!repos.length && !squads.length) return "";
  const l: string[] = [];
  if (repos.length) {
    l.push("Repositórios de infra do operador (use para saber onde olhar e onde propor mudança, sempre por MR):");
    for (const r of repos) l.push(`- ${PAPEIS[r.papel as Papel] ?? r.papel}: ${r.caminho} (${nomeProvedor(r.provedor)}${r.ramo_padrao ? `, ramo ${r.ramo_padrao}` : ""})${r.descricao ? `. ${r.descricao}` : ""}`);
  }
  if (squads.length) {
    l.push("Squads que o operador apoia na esteira:");
    for (const s of squads) l.push(`- ${s.nome}: ${s.origens.join(", ") || "sem origem cadastrada"}`);
  }
  return l.join("\n");
}

// ---- provedores ----------------------------------------------------------------------------

const FABRICA = { gitlab, github } as const;

export function montarProvedores(defs: ProvedorDef[]): Map<string, ProvedorCI> {
  return new Map(defs.map((d) => [d.id, FABRICA[d.tipo](d)]));
}

// ---- banco ---------------------------------------------------------------------------------

export async function listarCadastro() {
  const squads = await q<any>(`SELECT s.id, s.nome, s.descricao, s.ativo,
      coalesce(json_agg(json_build_object('id', o.id, 'provedor', o.provedor, 'tipo', o.tipo, 'caminho', o.caminho, 'externo_id', o.externo_id, 'incluir_subgrupos', o.incluir_subgrupos) ORDER BY o.caminho) FILTER (WHERE o.id IS NOT NULL), '[]') AS origens
    FROM atlas.squads s LEFT JOIN atlas.squad_origens o ON o.squad_id = s.id GROUP BY s.id ORDER BY s.nome`);
  const repositorios = await q<any>(`SELECT id, provedor, caminho, externo_id, papel, descricao, ramo_padrao, url, vigiar FROM atlas.repositorios ORDER BY papel, caminho`);
  return { squads: squads.map((s) => ({ ...s, id: Number(s.id), origens: s.origens.map((o: any) => ({ ...o, id: Number(o.id) })) })), repositorios: repositorios.map((r) => ({ ...r, id: Number(r.id) })) };
}

/** O mapa para o pedido da missão; vazio se nada foi cadastrado (ou o banco ainda não tem as tabelas). */
export async function mapaParaMissao(nomeProvedor?: (id: string) => string): Promise<string> {
  try {
    const { squads, repositorios } = await listarCadastro();
    return textoDoMapa(repositorios, squads.filter((s) => s.ativo).map((s) => ({ nome: s.nome, origens: s.origens.map((o: any) => o.caminho) })), nomeProvedor);
  } catch { return ""; }
}
