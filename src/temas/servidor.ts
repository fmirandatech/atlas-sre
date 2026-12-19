/**
 * Temas no servidor: lê os embutidos (ui/src/temas/<id>/tema.yaml) e os do usuário
 * (~/.config/atlas/temas/<id>/tema.yaml, ou ATLAS_TEMAS_DIR), valida cada um com o mesmo validador
 * da interface e monta a lista que o atlas-web entrega em GET /api/temas e que a entrada usa para
 * vestir as páginas de login e de boas-vindas com o tema padrão da instalação.
 *
 * Nunca lança por causa de tema ruim: um tema que não passa vira um item recusado, com o campo e
 * o motivo, e sem os dados. Não segue atalho (symlink), não lê arquivo grande, não lê pasta demais.
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { lerTemaYaml } from "./ler-yaml.ts";
import { FONTES, LIMITE_ARQUIVO, TEMA_INICIAL, resolverEmbutidos, validarTema, type Problema, type Tema } from "./tema.ts";
import { CATALOGO_BASE } from "../../ui/src/vocabulario.ts";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PASTA_EMBUTIDOS = join(RAIZ, "ui", "src", "temas");

/** Onde moram os temas do usuário. ATLAS_TEMAS_DIR muda o lugar (testes, instalações fora do padrão). */
export function pastaTemasDoUsuario(): string {
  return process.env.ATLAS_TEMAS_DIR || join(homedir(), ".config", "atlas", "temas");
}

/** Quantos temas do usuário o Atlas lê; os que passarem disso aparecem recusados. */
export const LIMITE_TEMAS = 40;
/** Quantas entradas da pasta o Atlas olha (pasta com lixo demais não trava a lista). */
const LIMITE_ENTRADAS = 200;
const RE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface ItemEmbutido { id: string; nome: string; descricao: string; autor: string; origem: "embutido"; ok: true }
export interface ItemAceito {
  id: string; nome: string; descricao: string; autor: string; origem: "usuario"; ok: true;
  /** O tema.yaml como foi lido: a interface revalida com o mesmo validador antes de aplicar. */
  dados: unknown;
  avisos: Problema[];
}
export interface ItemRecusado { id: string; origem: "usuario"; ok: false; erros: Problema[] }
export type ItemTema = ItemEmbutido | ItemAceito | ItemRecusado;

export interface ListaDeTemas {
  /** O tema padrão desta instalação, já conferido (um que existe e foi aceito). */
  padrao: string;
  /** O que está escrito em tema: no atlas.config.yaml geral (null se nada). */
  padrao_configurado: string | null;
  /** Quando o configurado não vale, o porquê (e o padrão cai no tema inicial). */
  padrao_aviso: string | null;
  /** A pasta dos temas do usuário, com ~ no lugar da home. */
  pasta: string;
  temas: ItemTema[];
}

/** Lê e resolve os temas embutidos do disco. Embutido recusado fica de fora, com log. */
export function lerEmbutidos(pasta = PASTA_EMBUTIDOS): Record<string, Tema> {
  const lidos: Record<string, unknown> = {};
  let ids: string[] = [];
  try { ids = readdirSync(pasta); } catch { return {}; }
  for (const id of ids) {
    const arq = join(pasta, id, "tema.yaml");
    if (!RE_ID.test(id) || !existsSync(arq)) continue;
    const r = lerTemaYaml(readFileSync(arq, "utf8"));
    if (r.ok) lidos[id] = r.dados;
    else console.error(`tema embutido ${id}: ${r.erros.map((e) => `${e.campo}: ${e.motivo}`).join("; ")}`);
  }
  const { temas, recusados } = resolverEmbutidos(lidos, Object.keys(CATALOGO_BASE));
  for (const [id, es] of Object.entries(recusados)) console.error(`tema embutido ${id}: ${es.map((e) => `${e.campo}: ${e.motivo}`).join("; ")}`);
  return temas;
}

let emCache: Record<string, Tema> | null = null;
/** Os embutidos do disco, lidos uma vez por processo (só mudam com uma atualização, que reinicia). */
export function embutidosDoDisco(): Record<string, Tema> { return (emCache ??= lerEmbutidos()); }

/** Nome de pasta mostrável: sem controle, curto. (A interface mostra como texto, nunca como HTML.) */
function idMostravel(nome: string): string {
  const limpo = nome.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]/g, "?");
  return limpo.length > 60 ? `${limpo.slice(0, 57)}...` : limpo;
}

/** Assinatura do tema.yaml (lstat, sem seguir atalho): muda quando o arquivo muda. */
type Assinatura = string;
const assinaturaDe = (st: { ino: number | bigint; size: number | bigint; mtimeMs: number; ctimeMs: number }): Assinatura => `${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}`;

/**
 * Lê o tema.yaml de uma pasta sem seguir atalho e com limite de tamanho. Devolve o texto ou o
 * problema. A pasta já foi conferida (não é atalho) por quem chama.
 */
function lerArquivoSeguro(raizReal: string, pastaTema: string): { ok: true; texto: string } | { ok: false; erro: Problema } {
  const arq = join(pastaTema, "tema.yaml");
  let st;
  try { st = lstatSync(arq); } catch { return { ok: false, erro: { campo: "arquivo", motivo: "a pasta não tem tema.yaml" } }; }
  if (st.isSymbolicLink()) return { ok: false, erro: { campo: "arquivo", motivo: "tema.yaml é um atalho: o Atlas não segue atalhos" } };
  if (!st.isFile()) return { ok: false, erro: { campo: "arquivo", motivo: "tema.yaml não é um arquivo comum" } };
  if (st.size > LIMITE_ARQUIVO) return { ok: false, erro: { campo: "arquivo", motivo: `grande demais (limite de ${LIMITE_ARQUIVO / 1024} KiB)` } };
  let real: string;
  try { real = realpathSync(arq); } catch { return { ok: false, erro: { campo: "arquivo", motivo: "não consegui ler o arquivo" } }; }
  if (!real.startsWith(raizReal + sep)) return { ok: false, erro: { campo: "arquivo", motivo: "o arquivo fica fora da pasta de temas" } };
  let fd: number | null = null;
  try {
    // O_NOFOLLOW: se alguém trocar o arquivo por um atalho entre a conferência e a leitura, a abertura falha.
    // O_NONBLOCK: se trocarem por um FIFO, abrir não trava o processo esperando quem escreva.
    fd = openSync(arq, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    // Confere de novo, agora sobre o que foi aberto de fato: só arquivo comum, dentro do limite.
    const aberto = fstatSync(fd);
    if (!aberto.isFile()) return { ok: false, erro: { campo: "arquivo", motivo: "tema.yaml não é um arquivo comum" } };
    if (aberto.size > LIMITE_ARQUIVO) return { ok: false, erro: { campo: "arquivo", motivo: `grande demais (limite de ${LIMITE_ARQUIVO / 1024} KiB)` } };
    const buf = Buffer.alloc(LIMITE_ARQUIVO + 1);
    const n = readSync(fd, buf, 0, buf.length, 0);
    if (n > LIMITE_ARQUIVO) return { ok: false, erro: { campo: "arquivo", motivo: `grande demais (limite de ${LIMITE_ARQUIVO / 1024} KiB)` } };
    return { ok: true, texto: buf.subarray(0, n).toString("utf8") };
  } catch {
    return { ok: false, erro: { campo: "arquivo", motivo: "não consegui ler o arquivo" } };
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** Um tema do usuário já lido e validado (interno: inclui o tema resolvido). */
type Lido = (ItemAceito & { tema: Tema }) | ItemRecusado;

/**
 * Cache dos temas lidos, por pasta: só relê e revalida o tema.yaml cuja assinatura (inode, tamanho,
 * data de modificação e de mudança) mudou. Vale para o mesmo conjunto de embutidos.
 */
const cache = new Map<string, { assinatura: Assinatura; embutidos: Record<string, Tema>; item: Lido }>();
/** Quantas vezes um tema.yaml foi lido e validado de fato (para os testes do cache). */
export const contagem = { leituras: 0 };

/** Lê um tema do usuário (a pasta <raiz>/<nome>), com o cache. A pasta já foi conferida por quem chama. Nunca lança. */
function lerUm(raizReal: string, nome: string, embutidos: Record<string, Tema>): Lido {
  const chave = join(raizReal, nome);
  let assinatura: Assinatura | null = null;
  try { assinatura = assinaturaDe(lstatSync(join(chave, "tema.yaml"))); } catch { assinatura = null; }
  const visto = cache.get(chave);
  if (assinatura && visto && visto.assinatura === assinatura && visto.embutidos === embutidos) return visto.item;
  const item = lerSemCache(raizReal, nome, embutidos);
  if (assinatura) cache.set(chave, { assinatura, embutidos, item }); else cache.delete(chave);
  return item;
}

function lerSemCache(raizReal: string, nome: string, embutidos: Record<string, Tema>): Lido {
  contagem.leituras++;
  try {
    const arq = lerArquivoSeguro(raizReal, join(raizReal, nome));
    if (!arq.ok) return { id: nome, origem: "usuario", ok: false, erros: [arq.erro] };
    const lido = lerTemaYaml(arq.texto);
    if (!lido.ok) return { id: nome, origem: "usuario", ok: false, erros: lido.erros };
    const r = validarTema(lido.dados, { idEsperado: nome, embutidos, doUsuario: true, chavesVocabulario: Object.keys(CATALOGO_BASE) });
    if (r.ok === false) return { id: nome, origem: "usuario", ok: false, erros: r.erros };
    return { id: r.tema.id, nome: r.tema.nome, descricao: r.tema.descricao, autor: r.tema.autor, origem: "usuario", ok: true, dados: lido.dados, tema: r.tema, avisos: r.avisos };
  } catch (err) {
    // Qualquer surpresa vira recusa daquele tema, nunca erro na lista inteira.
    return { id: nome, origem: "usuario", ok: false, erros: [{ campo: "arquivo", motivo: `não consegui ler o tema (${err instanceof Error ? err.message.split("\n")[0].slice(0, 120) : "erro"})` }] };
  }
}

/** Confere a pasta de um tema (não é atalho, é pasta, nome é id, não é embutido). Devolve o problema, ou null. */
function problemaDaPasta(raizReal: string, nome: string, embutidos: Record<string, Tema>): Problema | null | "ignorar" {
  let st;
  try { st = lstatSync(join(raizReal, nome)); } catch { return { campo: "pasta", motivo: "a pasta do tema não existe" }; }
  if (st.isSymbolicLink()) return { campo: "pasta", motivo: "a pasta do tema é um atalho: o Atlas não segue atalhos" };
  if (!st.isDirectory()) return "ignorar";
  if (!RE_ID.test(nome) || nome.length > 40) return { campo: "pasta", motivo: "o nome da pasta precisa ser o id do tema: letras minúsculas, números e hífen (até 40)" };
  if (Object.hasOwn(embutidos, nome)) return { campo: "id", motivo: "já é o id de um tema embutido" };
  return null;
}

/**
 * Lê os temas do usuário de uma pasta: cada subpasta <id> com um tema.yaml. A pasta pode não
 * existir (lista vazia). Nunca lança. Os itens aceitos trazem o tema resolvido (uso interno).
 */
export function lerTemasDoUsuario(pasta: string, embutidos: Record<string, Tema>): Lido[] {
  let raizReal: string;
  try { raizReal = realpathSync(pasta); } catch { return []; }
  let nomes: string[];
  try { nomes = readdirSync(raizReal); } catch { return []; }
  nomes = nomes.sort((a, b) => a.localeCompare(b)).slice(0, LIMITE_ENTRADAS);
  const out: Lido[] = [];
  let lidos = 0;
  for (const nome of nomes) {
    if (nome.startsWith(".")) continue;
    const recusa = (p: Problema) => out.push({ id: idMostravel(nome), origem: "usuario", ok: false, erros: [p] });
    const problema = problemaDaPasta(raizReal, nome, embutidos);
    if (problema === "ignorar") continue;
    if (problema) { recusa(problema); continue; }
    if (++lidos > LIMITE_TEMAS) { recusa({ campo: "pasta", motivo: `temas demais (o Atlas lê até ${LIMITE_TEMAS})` }); continue; }
    out.push(lerUm(raizReal, nome, embutidos));
  }
  return out;
}

/**
 * O tema padrão da instalação: o configurado, se ele existe e foi aceito; senão o tema inicial,
 * com o motivo (quem chama escreve no log). Pura.
 */
export function padraoDaInstalacao(configurado: string | null, aceitos: Iterable<string>): { id: string; aviso: string | null } {
  if (!configurado) return { id: TEMA_INICIAL, aviso: null };
  const ids = new Set(aceitos);
  if (ids.has(configurado)) return { id: configurado, aviso: null };
  return { id: TEMA_INICIAL, aviso: `tema "${idMostravel(configurado)}" do atlas.config.yaml não existe ou foi recusado; usando "${TEMA_INICIAL}"` };
}

const avisosJaDados = new Set<string>();
/** Aviso no log uma vez por texto (a lista é pedida a cada abertura da Ponte). */
function avisarUmaVez(texto: string) {
  if (avisosJaDados.has(texto)) return;
  avisosJaDados.add(texto);
  console.warn(`temas: ${texto}`);
}

/** Monta a lista completa (GET /api/temas). Nunca lança. Os aceitos vão sem o tema resolvido: a interface revalida os dados. */
export function listaDeTemas(o: { pasta?: string; embutidos?: Record<string, Tema>; configurado?: string | null } = {}): ListaDeTemas {
  const pasta = o.pasta ?? pastaTemasDoUsuario();
  let embutidos: Record<string, Tema> = {};
  try { embutidos = o.embutidos ?? embutidosDoDisco(); } catch { embutidos = {}; }
  let doUsuario: Lido[] = [];
  try { doUsuario = lerTemasDoUsuario(pasta, embutidos); } catch { doUsuario = []; }
  const itensEmbutidos: ItemEmbutido[] = Object.values(embutidos).map((t) => ({ id: t.id, nome: t.nome, descricao: t.descricao, autor: t.autor, origem: "embutido", ok: true }));
  const aceitos = [...itensEmbutidos.map((t) => t.id), ...doUsuario.filter((t) => t.ok).map((t) => t.id)];
  const configurado = o.configurado ?? null;
  const p = padraoDaInstalacao(configurado, aceitos);
  if (p.aviso) avisarUmaVez(p.aviso);
  const home = homedir();
  return {
    padrao: p.id, padrao_configurado: configurado, padrao_aviso: p.aviso,
    pasta: pasta.startsWith(home + sep) ? `~${pasta.slice(home.length)}` : pasta,
    temas: [...itensEmbutidos, ...doUsuario.map((t) => { if (!t.ok) return t; const { tema: _t, ...semTema } = t; return semTema; })],
  };
}

/**
 * O tema (resolvido) da instalação, para as páginas da entrada: só o que precisa. Embutido não lê
 * pasta nenhuma; tema do usuário lê só a pasta dele (com o cache). Configurado que não vale cai no
 * tema inicial, com aviso no log uma vez. Nunca lança.
 */
export function temaDaInstalacao(configurado: string | null, o: { pasta?: string; embutidos?: Record<string, Tema> } = {}): Tema | null {
  let embutidos: Record<string, Tema> = {};
  try { embutidos = o.embutidos ?? embutidosDoDisco(); } catch { return null; }
  const inicial = embutidos[TEMA_INICIAL] ?? null;
  if (!configurado) return inicial;
  if (Object.hasOwn(embutidos, configurado)) return embutidos[configurado];
  try {
    const raizReal = realpathSync(o.pasta ?? pastaTemasDoUsuario());
    if (problemaDaPasta(raizReal, configurado, embutidos) === null) {
      const item = lerUm(raizReal, configurado, embutidos);
      if (item.ok) return item.tema;
    }
  } catch { /* pasta ausente: cai no inicial */ }
  avisarUmaVez(padraoDaInstalacao(configurado, []).aviso!);
  return inicial;
}

// ---- páginas da entrada ----------------------------------------------------------------

/** Fontes que a entrada serve para as páginas dela (arquivo do pacote de fontes, só latin). */
/** peso: um número, ou a faixa "200 800" de uma fonte variável. pacote: a pasta em node_modules. */
export const ARQUIVOS_DE_FONTE: Record<string, { familia: string; pacote: string; arquivos: Array<{ peso: string; arquivo: string }> }> = {
  "saira-condensed": { familia: "Saira Condensed", pacote: "@fontsource/saira-condensed", arquivos: [400, 600].map((peso) => ({ peso: String(peso), arquivo: `saira-condensed-latin-${peso}-normal.woff2` })) },
  "jetbrains-mono": { familia: "JetBrains Mono", pacote: "@fontsource/jetbrains-mono", arquivos: [400].map((peso) => ({ peso: String(peso), arquivo: `jetbrains-mono-latin-${peso}-normal.woff2` })) },
  // A sem serifa do tema padrão: um arquivo só, variável de 200 a 800 (o mesmo que a interface usa).
  "manrope": { familia: "Manrope Variable", pacote: "@fontsource-variable/manrope", arquivos: [{ peso: "200 800", arquivo: "manrope-latin-wght-normal.woff2" }] },
};

/** Caminho no disco de um arquivo de fonte pedido pela página da entrada (só os da lista). */
export function arquivoDeFonte(nome: string): string | null {
  for (const f of Object.values(ARQUIVOS_DE_FONTE)) {
    if (f.arquivos.some((a) => a.arquivo === nome)) return join(RAIZ, "node_modules", ...f.pacote.split("/"), "files", nome);
  }
  return null;
}

/**
 * O bloco <style> que veste as páginas da entrada com o tema: as variáveis que login.css usa,
 * a fonte de rótulo (com o @font-face, quando é uma das embutidas) e o raio. Os valores vêm de um
 * tema já validado (cor em hex, fonte da lista, raio na faixa), então não há como escapar do CSS.
 * Sem script: a CSP da entrada só aceita script do próprio endereço.
 */
export function estiloDaEntrada(tema: Tema): string {
  const c = tema.cores;
  const faces = [tema.fontes.rotulo, tema.fontes.dado]
    .filter((f, i, l) => l.indexOf(f) === i && Object.hasOwn(ARQUIVOS_DE_FONTE, f))
    .flatMap((f) => ARQUIVOS_DE_FONTE[f].arquivos.map((a) => `@font-face{font-family:"${ARQUIVOS_DE_FONTE[f].familia}";font-weight:${a.peso};font-style:normal;font-display:swap;src:url("/entrada/fonte/${a.arquivo}") format("woff2")}`));
  const vars: Record<string, string> = {
    "--fundo": c.fundo, "--painel": c.painel, "--texto": c.texto, "--fraco": c["texto-fraco"], "--acento": c.acento,
    "--erro": c.alerta, "--ok": c.ok, "--linha": c.linha, "--campo": c.campo, "--sobre-acento": c["sobre-cor"],
    "--fonte": FONTES[tema.fontes.rotulo], "--fonte-dado": FONTES[tema.fontes.dado], "--raio": `${tema.formas.raio}px`,
  };
  const raiz = `:root{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}`;
  return `<style id="tema-instalacao">${faces.join("")}${raiz}</style>`;
}

/** Escreve o estilo do tema numa página da entrada (antes de </head>) e marca o tema na raiz. */
export function vestirPagina(html: string, tema: Tema | null): string {
  if (!tema) return html;
  const estilo = estiloDaEntrada(tema);
  // Por função: nenhum $ de um valor vira padrão especial do replace.
  return html
    .replace(/<html([^>]*)>/, (_todo, attrs: string) => `<html${attrs} data-tema="${tema.id}">`)
    .replace("</head>", () => `${estilo}\n</head>`);
}
