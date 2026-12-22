/**
 * Tripulação (plano 5B): os agentes do pacote como colegas. Um arquivo por agente em .atlas/agentes/<id>.md,
 * no formato dos agentes do Claude Code mais cargo, cor, avatar e autonomia_max. Os agentes do projeto
 * (.claude/agents da pasta) entram direto, com os campos do Atlas numa sobreposição. O agente só restringe:
 * a missão dele nunca passa do teto de autonomia que ele declara, e o portão continua por baixo.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify as stringifyYaml, parse as parseYaml, parseDocument } from "yaml";
import { lerPapel, corValida, type Agente } from "./agentes.ts";
import { modoAtual } from "./autonomia.ts";

export const ORDEM_AUTONOMIA = ["leitura", "plano", "propoe", "aceita-edicoes", "auto", "livre"];
export const RE_ID_AGENTE = /^[a-z][a-z0-9-]{1,39}$/;
const RESERVADOS = new Set(["atlas"]);

/** A autonomia da missão, limitada pelo teto do agente. Pura. */
export function limitarAutonomia(pedidaBruta: string, maxBruto: string | undefined): string {
  const pedida = modoAtual(pedidaBruta), max = maxBruto && modoAtual(maxBruto);
  if (!max) return pedida;
  const i = ORDEM_AUTONOMIA.indexOf(pedida), j = ORDEM_AUTONOMIA.indexOf(max);
  if (i < 0 || j < 0) return pedida;
  return i <= j ? pedida : max;
}

export type EstadoAgente = { estado: "livre" } | { estado: "trabalhando" | "esperando"; missao: number };

/** Estado de cada agente pelas missões abertas e aprovações pendentes. Pura. */
export function estadoDaTripulacao(ags: { id: string }[], missoes: { id: number | string; agente: string; estado: string }[], pendentes: { missao_id: number | string | null }[]): Record<string, EstadoAgente> {
  const comPendencia = new Set(pendentes.map((p) => Number(p.missao_id)));
  const out: Record<string, EstadoAgente> = {};
  for (const a of ags) {
    const delas = missoes.filter((m) => m.agente === a.id);
    const esperando = delas.find((m) => m.estado === "aguardando" || comPendencia.has(Number(m.id)));
    const trabalhando = delas.find((m) => m.estado === "rodando" || m.estado === "fila");
    out[a.id] = esperando ? { estado: "esperando", missao: Number(esperando.id) }
      : trabalhando ? { estado: "trabalhando", missao: Number(trabalhando.id) } : { estado: "livre" };
  }
  return out;
}

export interface DadosAgente { id: string; nome: string; cargo?: string; descricao?: string; cor?: string; autonomia_max?: string; modelo?: string; ferramentas?: string; avatar?: string; instrucoes?: string }

/** Motivo para recusar os dados de um agente, ou null. Pura. */
export function validarAgente(d: Partial<DadosAgente>): string | null {
  if (!RE_ID_AGENTE.test(String(d.id ?? ""))) return "id: letras minúsculas, números e hífen, começando por letra (2 a 40)";
  if (RESERVADOS.has(String(d.id))) return `o id "${d.id}" é do agente geral do Atlas`;
  if (!String(d.nome ?? "").trim() || String(d.nome).length > 60) return "nome: de 1 a 60 caracteres";
  if (d.cor && !corValida(d.cor)) return "cor: use o formato #rrggbb";
  if (d.autonomia_max && !ORDEM_AUTONOMIA.includes(d.autonomia_max)) return "autonomia máxima inválida";
  if (d.modelo && !/^(haiku|sonnet|opus)$/.test(d.modelo)) return "modelo: haiku, sonnet ou opus";
  for (const [k, max] of [["cargo", 80], ["descricao", 500], ["instrucoes", 20000]] as const) if (String(d[k] ?? "").length > max) return `${k}: no máximo ${max} caracteres`;
  return null;
}

/** O .md do agente, no formato dos agentes do Claude Code mais os campos da tripulação. */
export function arquivoDoAgente(d: DadosAgente): string {
  const fm: Record<string, string> = { name: d.nome.trim(), description: String(d.descricao ?? "").trim() };
  if (d.cargo?.trim()) fm.cargo = d.cargo.trim();
  if (d.cor) fm.cor = d.cor;
  if (d.avatar) fm.avatar = d.avatar;
  if (d.autonomia_max) fm.autonomia_max = d.autonomia_max;
  if (d.modelo) fm.model = d.modelo;
  if (d.ferramentas?.trim()) fm.tools = d.ferramentas.trim();
  return `---\n${stringifyYaml(fm).trim()}\n---\n${String(d.instrucoes ?? "").trim()}\n`;
}

export const pastaDosAgentes = (pasta: string) => join(pasta, ".atlas", "agentes");

export function gravarAgente(pasta: string, d: DadosAgente): void {
  const motivo = validarAgente(d); if (motivo) throw new Error(motivo);
  const dir = pastaDosAgentes(pasta);
  const atual = existsSync(join(dir, `${d.id}.md`)) ? frontmatter(readFileSync(join(dir, `${d.id}.md`), "utf8")) : null;
  if (existsSync(join(pastaDoProjeto(pasta), `${d.id}.md`)) && (!atual || atual.do_projeto === true)) throw new Error(`o id "${d.id}" já é de um agente do projeto (.claude/agents)`);
  const texto = arquivoDoAgente(d);
  escreverAtomico(join(dir, `${d.id}.md`), atual?.versao_propria === true ? texto.replace(/^---\n/, "---\nversao_propria: true\n") : texto);
}

export function removerAgente(pasta: string, id: string): void {
  if (!RE_ID_AGENTE.test(id)) throw new Error("id inválido");
  const arq = join(pastaDosAgentes(pasta), `${id}.md`);
  if (!existsSync(arq)) throw new Error("agente não encontrado");
  renameSync(arq, join(pastaDosAgentes(pasta), `.removido-${id}-${Date.now()}.md`));
}

// ---- agentes do projeto (.claude/agents), lidos direto --------------------------------------------

export const pastaDoProjeto = (pasta: string) => join(pasta, ".claude", "agents");

/** Campos do Atlas que uma sobreposição guarda por cima de um agente do projeto. */
export interface Sobreposicao { cargo?: string; cor?: string; avatar?: string; autonomia_max?: string; oculto?: boolean }
const CAMPOS_SOBREPOSTOS = ["cargo", "cor", "avatar", "autonomia_max"] as const;

export interface Membro {
  agente: Agente;
  /** "atlas": arquivo em .atlas/agentes. "projeto": .claude/agents da pasta, com a sobreposição, se houver. */
  origem: "atlas" | "projeto";
  oculto: boolean;
  /** Cópia do Atlas de um agente do projeto, com o texto diferente do original (a pessoa escolhe). */
  divergente: boolean;
  instrucoesDoProjeto?: string;
  /** Sobreposição cujo agente do projeto sumiu. */
  orfa: boolean;
  /** O arquivo do projeto não pôde ser lido (frontmatter ou YAML inválido). */
  erro?: string;
}

function frontmatter(texto: string): Record<string, any> | null {
  const m = texto.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return null;
  try { const fm = parseYaml(m[1]); return fm && typeof fm === "object" && !Array.isArray(fm) ? fm : null; } catch { return null; }
}

function lerDir(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(dir)) return out;
  for (const a of readdirSync(dir).filter((x) => x.endsWith(".md") && !x.startsWith(".") && x !== "README.md").sort()) {
    const id = a.replace(/\.md$/, "");
    if (!RE_ID_AGENTE.test(id) || RESERVADOS.has(id)) continue;
    try { out.set(id, readFileSync(join(dir, a), "utf8")); } catch { /* link quebrado, pasta com nome .md: ignorado, não derruba a tripulação */ }
  }
  return out;
}

/** Aplica a sobreposição (só os campos válidos) sobre o agente do projeto. Pura. */
function sobrepor(a: Agente, fm: Record<string, any>): Agente {
  const extra = lerPapel(a.id, `---\n${stringifyYaml({ cargo: fm.cargo, cor: fm.cor, avatar: fm.avatar, autonomia_max: fm.autonomia_max })}---\n`);
  return { ...a, ...(extra?.cargo ? { cargo: extra.cargo } : {}), ...(extra?.cor ? { cor: extra.cor } : {}), ...(extra?.avatar ? { avatar: extra.avatar } : {}), ...(extra?.autonomiaMax ? { autonomiaMax: a.autonomiaMax ? limitarAutonomia(extra.autonomiaMax, a.autonomiaMax) : extra.autonomiaMax } : {}) };
}

/**
 * A tripulação da pasta: os agentes do Atlas (.atlas/agentes) primeiro, depois os do projeto (.claude/agents),
 * com a sobreposição do Atlas por cima. O Atlas nunca escreve em .claude/agents.
 */
/** As duas pastas são a mesma (uma é link para a outra)? Aí não há sobreposição nem cópia: só o projeto. */
function mesmaPasta(pasta: string): boolean {
  try { return realpathSync(pastaDosAgentes(pasta)) === realpathSync(pastaDoProjeto(pasta)); } catch { return false; }
}

export function tripulacaoDaPasta(pasta: string): Membro[] {
  const projeto = lerDir(pastaDoProjeto(pasta)), atlas = mesmaPasta(pasta) ? new Map<string, string>() : lerDir(pastaDosAgentes(pasta));
  const doProjeto = new Map<string, Agente>();
  const out: Membro[] = [], vistos = new Set<string>();
  const vazio = (id: string, origem: string): Agente => ({ id, nome: id, tipo: "papel", descricao: "", sistema: "", perfil: "forte", origem, ferramentasMcp: [], nativasIgnoradas: [] });
  const ilegiveis: string[] = [];
  for (const [id, t] of projeto) { const a = lerPapel(id, t); if (a) doProjeto.set(id, { ...a, origem: `.claude/agents/${id}.md` }); else ilegiveis.push(id); }
  for (const [id, t] of atlas) {
    const fm = frontmatter(t);
    if (fm?.do_projeto === true) continue; // sobreposição: entra junto do agente do projeto
    const a = lerPapel(id, t);
    if (!a) continue;
    const orig = doProjeto.get(id);
    const divergente = !!orig && fm?.versao_propria !== true && t.trim() !== projeto.get(id)!.trim();
    out.push({ agente: a, origem: "atlas", oculto: false, divergente, orfa: false, ...(divergente ? { instrucoesDoProjeto: orig!.sistema } : {}) });
    vistos.add(id);
  }
  for (const [id, a] of doProjeto) {
    if (vistos.has(id)) continue;
    const fm = atlas.has(id) ? frontmatter(atlas.get(id)!) : null;
    const sob = fm?.do_projeto === true ? fm : null;
    out.push({ agente: sob ? sobrepor(a, sob) : a, origem: "projeto", oculto: sob?.oculto === true, divergente: false, orfa: false });
    vistos.add(id);
  }
  for (const id of ilegiveis) {
    if (vistos.has(id)) continue;
    out.push({ agente: vazio(id, `.claude/agents/${id}.md`), origem: "projeto", oculto: true, divergente: false, orfa: false, erro: "o arquivo do projeto não pôde ser lido (o cabeçalho YAML está com erro)" });
    vistos.add(id);
  }
  for (const [id, t] of atlas) {
    const fm = frontmatter(t);
    if (fm?.do_projeto !== true || vistos.has(id)) continue;
    out.push({ agente: vazio(id, `.atlas/agentes/${id}.md`), origem: "projeto", oculto: true, divergente: false, orfa: true });
  }
  return out;
}

/** Os ids da tripulação em serviço (fora os ocultos), para quem só precisa da lista. */
export const idsDaTripulacao = (pasta: string) => tripulacaoDaPasta(pasta).filter((m) => !m.oculto).map((m) => m.agente.id);

const guardar = (pasta: string, id: string) => renameSync(join(pastaDosAgentes(pasta), `${id}.md`), join(pastaDosAgentes(pasta), `.removido-${id}-${Date.now()}.md`));

function escreverAtomico(arq: string, texto: string) {
  mkdirSync(dirname(arq), { recursive: true });
  const tmp = `${arq}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
  writeFileSync(tmp, texto, { flag: "wx" });
  renameSync(tmp, arq);
}

/** Grava (mesclando) a sobreposição de um agente do projeto. */
export function gravarSobreposicao(pasta: string, id: string, campos: Sobreposicao): void {
  if (mesmaPasta(pasta)) throw new Error(".atlas/agentes e .claude/agents são a mesma pasta (link): o Atlas não guarda campos próprios aqui");
  if (!RE_ID_AGENTE.test(id) || !existsSync(join(pastaDoProjeto(pasta), `${id}.md`))) throw new Error("esse agente não está no projeto (.claude/agents)");
  const arq = join(pastaDosAgentes(pasta), `${id}.md`);
  const atual = existsSync(arq) ? frontmatter(readFileSync(arq, "utf8")) : null;
  if (atual && atual.do_projeto !== true) throw new Error("este agente tem uma cópia própria no Atlas; edite a cópia");
  const fm: Record<string, any> = { do_projeto: true };
  for (const k of CAMPOS_SOBREPOSTOS) { const v = k in campos ? campos[k] : atual?.[k]; if (v) fm[k] = String(v).trim(); }
  const oculto = "oculto" in campos ? campos.oculto : atual?.oculto === true;
  if (oculto) fm.oculto = true;
  if (fm.autonomia_max) fm.autonomia_max = modoAtual(fm.autonomia_max);
  if (fm.cor && !corValida(fm.cor)) throw new Error("cor: use o formato #rrggbb");
  if (fm.autonomia_max && !ORDEM_AUTONOMIA.includes(fm.autonomia_max)) throw new Error("autonomia máxima inválida");
  if (fm.cargo && fm.cargo.length > 80) throw new Error("cargo: no máximo 80 caracteres");
  escreverAtomico(arq, `---\n${stringifyYaml(fm).trim()}\n---\nCampos do Atlas por cima de .claude/agents/${id}.md (o resto vem de lá).\n`);
}

/**
 * Edita um agente do projeto no próprio arquivo dele (.claude/agents/<id>.md): nome, descrição e instruções.
 * O resto do cabeçalho (tools, model, comentários) fica como está. Só grava se algo mudou. Devolve se gravou.
 */
export function gravarDoProjeto(pasta: string, id: string, d: { nome: string; descricao: string; instrucoes: string }): boolean {
  const arq = join(pastaDoProjeto(pasta), `${id}.md`);
  if (!RE_ID_AGENTE.test(id) || !existsSync(arq)) throw new Error("esse agente não está no projeto (.claude/agents)");
  const nome = String(d.nome ?? "").trim(), descricao = String(d.descricao ?? "").trim(), instrucoes = String(d.instrucoes ?? "").trim();
  if (!nome || nome.length > 60) throw new Error("nome: de 1 a 60 caracteres");
  if (descricao.length > 500) throw new Error("descricao: no máximo 500 caracteres");
  if (instrucoes.length > 20000) throw new Error("instrucoes: no máximo 20000 caracteres");
  const texto = readFileSync(arq, "utf8");
  const m = texto.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) throw new Error("o arquivo do projeto não tem cabeçalho válido; corrija-o antes de editar aqui");
  const doc = parseDocument(m[1]);
  if (doc.errors.length) throw new Error("o cabeçalho YAML do arquivo do projeto está com erro; corrija-o antes de editar aqui");
  const atual = lerPapel(id, texto);
  if (atual && atual.nome === nome && atual.descricao === descricao && atual.sistema === instrucoes) return false;
  doc.set("name", nome);
  doc.set("description", descricao);
  escreverAtomico(arq, `---\n${doc.toString().trimEnd()}\n---\n${instrucoes}\n`);
  return true;
}

/** Cópias do antigo "importar" idênticas ao original: guardadas como .removido, e o agente passa a ser lido direto. */
export function absorverCopiasIdenticas(pasta: string): string[] {
  if (mesmaPasta(pasta)) return [];
  const projeto = lerDir(pastaDoProjeto(pasta)), feitos: string[] = [];
  for (const [id, t] of lerDir(pastaDosAgentes(pasta))) {
    if (projeto.has(id) && t.trim() === projeto.get(id)!.trim()) { guardar(pasta, id); feitos.push(id); }
  }
  return feitos;
}

/** A cópia do Atlas difere do projeto: "projeto" guarda a cópia e leva os campos do Atlas; "atlas" fixa a cópia. */
export function resolverDivergencia(pasta: string, id: string, usar: "projeto" | "atlas"): void {
  const m = tripulacaoDaPasta(pasta).find((x) => x.agente.id === id);
  if (!m?.divergente) throw new Error("este agente não tem divergência com o projeto");
  const arq = join(pastaDosAgentes(pasta), `${id}.md`);
  if (usar === "atlas") {
    const t = readFileSync(arq, "utf8");
    escreverAtomico(arq, t.replace(/^---\n/, "---\nversao_propria: true\n"));
    return;
  }
  const a = m.agente, copia = readFileSync(arq, "utf8");
  guardar(pasta, id);
  try { gravarSobreposicao(pasta, id, { cargo: a.cargo, cor: a.cor, avatar: a.avatar, autonomia_max: a.autonomiaMax }); }
  catch (e) { escreverAtomico(arq, copia); throw e; } // a cópia volta; nada se perde
}

export type { Agente };

/** Catálogo de agentes prontos para DevOps/SRE, que vem com o Atlas (catalogo/agentes). */
export const DIR_CATALOGO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "catalogo", "agentes");

/** A tripulação inicial de cada papel, em ordem (o catálogo diz, em "papeis", a quem cada agente serve). */
export const ORDEM_POR_PAPEL: Record<string, string[]> = {
  techlead: ["implementador", "revisor-de-mr", "testes", "documentador", "vigia-de-pipeline"],
  dev: ["implementador", "revisor-de-mr", "testes"],
  devops: ["plantao-de-alertas", "vigia-de-pipeline", "custo-de-nuvem", "auditor-de-seguranca"],
  arquiteto: ["revisor-de-arquitetura", "guardiao-de-dependencias", "documentador"],
  gerente: ["relator-de-status", "custo-de-nuvem"],
  outro: ["revisor-de-mr"],
};

/** Os ids da tripulação inicial do papel: a ordem acima, só os do catálogo que servem a ele. Pura. */
export function tripulacaoDoPapel(papel: string, cat: { id: string; papeis: string[] }[]): string[] {
  return (ORDEM_POR_PAPEL[papel] ?? []).filter((id) => cat.some((a) => a.id === id && a.papeis.includes(papel)));
}

export function catalogo(pasta: string): { id: string; nome: string; cargo: string; descricao: string; cor: string; autonomia_max: string; papeis: string[]; trabalho: string | null; ja: boolean }[] {
  if (!existsSync(DIR_CATALOGO)) return [];
  return readdirSync(DIR_CATALOGO).filter((x) => x.endsWith(".md")).sort().flatMap((a) => {
    const id = a.replace(/\.md$/, ""), p = lerPapel(id, readFileSync(join(DIR_CATALOGO, a), "utf8"));
    return p && RE_ID_AGENTE.test(id) ? [{ id, nome: p.nome, cargo: p.cargo ?? "", descricao: p.descricao, cor: p.cor ?? "", autonomia_max: p.autonomiaMax ?? "", papeis: p.papeis ?? [], trabalho: p.trabalho ?? null, ja: existsSync(join(pastaDosAgentes(pasta), a)) || existsSync(join(pastaDoProjeto(pasta), a)) }] : [];
  });
}

/** Copia agentes do catálogo para a tripulação do pacote, sem sobrescrever. Devolve os adicionados. */
export function adicionarDoCatalogo(pasta: string, ids: string[]): string[] {
  const livres = new Set(catalogo(pasta).filter((x) => !x.ja).map((x) => x.id));
  const feitos: string[] = [];
  mkdirSync(pastaDosAgentes(pasta), { recursive: true });
  for (const id of ids) {
    if (!livres.has(id)) continue;
    writeFileSync(join(pastaDosAgentes(pasta), `${id}.md`), readFileSync(join(DIR_CATALOGO, `${id}.md`)), { flag: "wx" });
    feitos.push(id);
  }
  return feitos;
}

type Rota = (url: URL, corpo: any, params: Record<string, string>) => Promise<{ status: number; corpo: unknown }>;
const ok = (corpo: unknown, status = 200) => ({ status, corpo });
const falha = (status: number, e: any) => ({ status, corpo: { erro: String(e?.message ?? e) } });

/** Rotas da estação Tripulação (escrita em /config: só o administrador, pela entrada). */
export function rotasDaTripulacao(pasta: () => string): Record<string, Rota> {
  return {
    "GET /config/agentes": async () => {
      absorverCopiasIdenticas(pasta());
      return ok({ pasta: pastaDosAgentes(pasta()), projeto: pastaDoProjeto(pasta()), agentes: tripulacaoDaPasta(pasta()).map(({ agente: a, origem, oculto, divergente, orfa, instrucoesDoProjeto, erro }) => ({
        id: a.id, nome: a.nome, cargo: a.cargo ?? "", descricao: a.descricao, cor: a.cor ?? "", autonomia_max: a.autonomiaMax ?? "", avatar: a.avatar ?? "", instrucoes: a.sistema,
        origem, oculto, divergente, orfa, ...(erro ? { erro } : {}), ...(divergente ? { instrucoes_do_projeto: instrucoesDoProjeto } : {}),
      })) });
    },
    "POST /config/agentes": async (_u, b) => {
      try {
        const id = String(b?.id ?? "");
        const m = tripulacaoDaPasta(pasta()).find((x) => x.agente.id === id);
        // Agente do projeto: nome, descrição e instruções no arquivo dele; cargo, cor e teto na sobreposição.
        if (m?.origem === "projeto" && !m.orfa && !m.erro) {
          gravarSobreposicao(pasta(), id, { cargo: b?.cargo ?? "", cor: b?.cor ?? "", avatar: b?.avatar ?? "", autonomia_max: b?.autonomia_max ?? "" });
          gravarDoProjeto(pasta(), id, { nome: b?.nome ?? "", descricao: b?.descricao ?? "", instrucoes: b?.instrucoes ?? "" });
        }
        else gravarAgente(pasta(), { id, nome: String(b?.nome ?? ""), cargo: b?.cargo, descricao: b?.descricao, cor: b?.cor || undefined, autonomia_max: b?.autonomia_max || undefined, avatar: b?.avatar || undefined, instrucoes: b?.instrucoes, modelo: b?.modelo || undefined, ferramentas: b?.ferramentas || undefined });
        return ok({ ok: true });
      } catch (e) { return falha(400, e); }
    },
    "POST /config/agentes/:id/voltar": async (_u, _b, p) => {
      try { gravarSobreposicao(pasta(), p.id, { oculto: false }); return ok({ ok: true }); } catch (e) { return falha(400, e); }
    },
    "POST /config/agentes/:id/divergencia": async (_u, b, p) => {
      const usar = b?.usar === "atlas" ? "atlas" : b?.usar === "projeto" ? "projeto" : null;
      if (!usar) return falha(400, "usar: projeto ou atlas");
      try { resolverDivergencia(pasta(), p.id, usar); return ok({ ok: true }); } catch (e) { return falha(400, e); }
    },
    "POST /config/agentes/:id/remover": async (_u, _b, p) => {
      try {
        const m = tripulacaoDaPasta(pasta()).find((x) => x.agente.id === p.id);
        // Agente do projeto não se apaga: sai da tripulação (oculto) e o arquivo do projeto fica.
        if (m?.origem === "projeto" && !m.orfa) gravarSobreposicao(pasta(), p.id, { oculto: true });
        else removerAgente(pasta(), p.id);
        return ok({ ok: true });
      } catch (e) { return falha(400, e); }
    },
    "GET /config/agentes/catalogo": async () => ok({ catalogo: catalogo(pasta()) }),
    "POST /config/agentes/catalogo": async (_u, b) => {
      const ids = Array.isArray(b?.ids) ? b.ids.map(String) : [];
      try { return ok({ adicionados: adicionarDoCatalogo(pasta(), ids) }); } catch (e) { return falha(400, e); }
    },
  };
}

/** Os agentes e times que o pacote declara na configuração dele (fora de .atlas/agentes); o Atlas geral não conta. Pura. */
export function declaradosForaDosArquivos<T extends { id: string; tipo: string }>(ags: T[], arquivos: string[]): T[] {
  const ja = new Set(arquivos);
  return ags.filter((a) => a.tipo !== "geral" && !ja.has(a.id));
}
