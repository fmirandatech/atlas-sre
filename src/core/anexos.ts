/**
 * Anexos das missões (17/11/2026): prints, planilhas, PDF e arquivos de texto.
 *
 * O painel sobe o arquivo (POST /anexos, corpo binário) e depois manda os ids junto do
 * pedido ou da intervenção. Aqui:
 *  - o tipo é conferido pelos primeiros bytes (não só pela extensão);
 *  - imagem grande é reduzida (limite da API: 5 MB por imagem);
 *  - planilha vira CSV por aba (LibreOffice), texto é guardado cortado; PDF vai inteiro;
 *  - o arquivo fica em state/anexos/<id>.<ext> (fora do git e do Obsidian).
 * O motor recebe AnexoPronto: imagem e PDF como bloco, o resto como texto.
 */
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { INSTANCIA, ROOT } from "../config.ts";
import { q } from "../db/client.ts";

const pexec = promisify(execFile);

/** Pasta dos anexos: em instância, uma por pacote (state/<id>/anexos). */
export const pastaDosAnexos = (raiz: string, inst: { id: string } | null) => inst ? join(raiz, "state", inst.id, "anexos") : join(raiz, "state", "anexos");
export const PASTA_ANEXOS = pastaDosAnexos(ROOT, INSTANCIA);
export const MAX_BYTES = 20 * 1024 * 1024;
export const MAX_POR_MENSAGEM = 10;
export const MAX_IMAGEM = 4.5 * 1024 * 1024;
export const MAX_LADO = 2000;
export const MAX_TEXTO = 150_000;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export class AnexoInvalido extends Error {}

export type Categoria = "imagem" | "pdf" | "planilha" | "texto";
export interface TipoDetectado { categoria: Categoria; mime: string; ext: string }

export type AnexoPronto =
  | { tipo: "imagem"; nome: string; mime: string; base64: string }
  | { tipo: "pdf"; nome: string; base64: string; texto: string | null }
  | { tipo: "texto"; nome: string; texto: string; resumo: string };

const ext = (nome: string) => (nome.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] ?? "");

/** Parece texto: UTF-8 válido, sem byte nulo e quase sem controle. */
function pareceTexto(b: Buffer): boolean {
  const amostra = b.subarray(0, 8192);
  if (amostra.includes(0)) return false;
  const s = amostra.toString("utf8");
  if (s.includes("�") && amostra.length < 8192) return false;
  const ruins = [...s].filter((c) => { const k = c.charCodeAt(0); return k < 32 && k !== 9 && k !== 10 && k !== 13 && k !== 12; }).length;
  return ruins / Math.max(1, s.length) < 0.01;
}

/** Tipo pelos primeiros bytes, conferido contra a extensão. Pura, testada. */
export function detectarTipo(nome: string, b: Buffer): TipoDetectado {
  const e = ext(nome);
  const ini = (sig: number[], off = 0) => sig.every((x, i) => b[off + i] === x);
  if (ini([0x89, 0x50, 0x4e, 0x47])) return { categoria: "imagem", mime: "image/png", ext: "png" };
  if (ini([0xff, 0xd8, 0xff])) return { categoria: "imagem", mime: "image/jpeg", ext: "jpg" };
  if (ini([0x47, 0x49, 0x46, 0x38])) return { categoria: "imagem", mime: "image/gif", ext: "gif" };
  if (ini([0x52, 0x49, 0x46, 0x46]) && ini([0x57, 0x45, 0x42, 0x50], 8)) return { categoria: "imagem", mime: "image/webp", ext: "webp" };
  if (ini([0x25, 0x50, 0x44, 0x46])) return { categoria: "pdf", mime: "application/pdf", ext: "pdf" };
  // xlsx e ods são zip; xls é OLE2. Só aceita se a extensão também for de planilha.
  if (ini([0x50, 0x4b, 0x03, 0x04]) && ["xlsx", "ods"].includes(e))
    return { categoria: "planilha", mime: e === "ods" ? "application/vnd.oasis.opendocument.spreadsheet" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: e };
  if (ini([0xd0, 0xcf, 0x11, 0xe0]) && e === "xls") return { categoria: "planilha", mime: "application/vnd.ms-excel", ext: "xls" };
  if (pareceTexto(b)) {
    if (e === "csv" || e === "tsv") return { categoria: "planilha", mime: "text/csv", ext: e };
    const permitidas = ["txt", "log", "json", "yaml", "yml", "md", "conf", "ini", "xml", "sql", "sh", "out", ""];
    if (permitidas.includes(e)) return { categoria: "texto", mime: "text/plain", ext: e || "txt" };
  }
  throw new AnexoInvalido(`tipo não aceito (${nome}): use imagem (png, jpg, webp, gif), PDF, planilha (xlsx, xls, ods, csv) ou texto (txt, log, json, yaml, md)`);
}

/** Corta texto longo e diz quanto ficou de fora. Pura, testada. */
export function cortarTexto(t: string, max = MAX_TEXTO): string {
  if (t.length <= max) return t;
  const parte = t.slice(0, max);
  const total = t.split("\n").length, mantidas = parte.split("\n").length;
  return `${parte}\n\n(cortado: ${mantidas} de ${total} linhas; use a ferramenta ler_anexo para o resto)`;
}

/** Nome seguro para mostrar e guardar. */
export const nomeLimpo = (n: string) => String(n ?? "arquivo").split(/[\\/]/).filter((p) => p && !/^\.+$/.test(p)).join("_").replace(/[\0\r\n]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "arquivo";

export const caminhoDoAnexo = (id: string, e: string) => {
  if (!UUID.test(id) || !/^[a-z0-9]{1,5}$/.test(e)) throw new AnexoInvalido("anexo inválido");
  return join(PASTA_ANEXOS, `${id}.${e}`);
};

async function reduzirImagem(b: Buffer, e: string): Promise<{ b: Buffer; mime: string; ext: string } | null> {
  const dir = mkdtempSync(join(tmpdir(), "atlas-img-"));
  try {
    const ent = join(dir, `in.${e}`), sai = join(dir, "out.jpg");
    writeFileSync(ent, b);
    const { stdout } = await pexec("magick", ["identify", "-format", "%w %h\n", `${ent}[0]`], { timeout: 20_000 });
    const [w, h] = stdout.trim().split("\n")[0].split(" ").map(Number);
    if (b.length <= MAX_IMAGEM && Math.max(w, h) <= MAX_LADO) return null;
    // PNG de print continua PNG quando cabe (texto fica nítido); senão JPEG de boa qualidade.
    const png = join(dir, "out.png");
    await pexec("magick", [`${ent}[0]`, "-resize", `${MAX_LADO}x${MAX_LADO}>`, png], { timeout: 30_000 });
    if (statSync(png).size <= MAX_IMAGEM && e === "png") return { b: readFileSync(png), mime: "image/png", ext: "png" };
    await pexec("magick", [`${ent}[0]`, "-resize", `${MAX_LADO}x${MAX_LADO}>`, "-quality", "88", sai], { timeout: 30_000 });
    return { b: readFileSync(sai), mime: "image/jpeg", ext: "jpg" };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Planilha -> CSV por aba (LibreOffice 7.2+ exporta cada aba com o filtro de índice -1). */
async function planilhaParaTexto(b: Buffer, e: string): Promise<{ texto: string; resumo: string }> {
  if (e === "csv" || e === "tsv") {
    const t = b.toString("utf8");
    const linhas = t.split("\n").filter(Boolean).length;
    return { texto: t, resumo: `planilha, ${linhas} linhas` };
  }
  const dir = mkdtempSync(join(tmpdir(), "atlas-plan-"));
  try {
    const ent = join(dir, `planilha.${e}`);
    writeFileSync(ent, b);
    await pexec("soffice", ["--headless", `-env:UserInstallation=file://${dir}/perfil`, "--convert-to",
      "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1", "--outdir", dir, ent], { timeout: 120_000 });
    const csvs = readdirSync(dir).filter((f) => f.endsWith(".csv")).sort();
    if (!csvs.length) throw new AnexoInvalido("não consegui ler a planilha (o LibreOffice não gerou CSV)");
    const partes: string[] = [], abas: string[] = [];
    for (const f of csvs) {
      const aba = f.replace(/^planilha-?/, "").replace(/\.csv$/, "") || "Planilha";
      const t = readFileSync(join(dir, f), "utf8").replace(/\n+$/, "");
      const n = t ? t.split("\n").length : 0;
      abas.push(`${aba} (${n} linhas)`);
      partes.push(`## Aba: ${aba}\n${t}`);
    }
    return { texto: partes.join("\n\n"), resumo: `planilha, ${csvs.length} aba${csvs.length > 1 ? "s" : ""}: ${abas.join(", ")}` };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Recebe o arquivo do painel: valida, prepara e guarda. */
export async function receberAnexo(nomeBruto: string, b: Buffer) {
  if (!b.length) throw new AnexoInvalido("arquivo vazio");
  if (b.length > MAX_BYTES) throw new AnexoInvalido(`arquivo grande demais (${(b.length / 1048576).toFixed(1)} MB; o limite é 20 MB)`);
  const nome = nomeLimpo(nomeBruto);
  let t = detectarTipo(nome, b);
  let dados = b, texto: string | null = null, resumo = "";
  if (t.categoria === "imagem") {
    const r = await reduzirImagem(b, t.ext).catch(() => null);
    if (r) { dados = r.b; t = { ...t, mime: r.mime, ext: r.ext }; resumo = `imagem reduzida para ${(r.b.length / 1024).toFixed(0)} KB`; }
    else resumo = "imagem";
    if (dados.length > 5 * 1024 * 1024) throw new AnexoInvalido("imagem grande demais mesmo depois de reduzida");
  } else if (t.categoria === "planilha") {
    const p = await planilhaParaTexto(b, t.ext);
    texto = p.texto; resumo = p.resumo;
  } else if (t.categoria === "pdf") {
    const dir = mkdtempSync(join(tmpdir(), "atlas-pdf-"));
    try {
      writeFileSync(join(dir, "a.pdf"), b);
      texto = (await pexec("pdftotext", ["-layout", join(dir, "a.pdf"), "-"], { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 })).stdout;
    } catch { texto = null; } finally { rmSync(dir, { recursive: true, force: true }); }
    const paginas = (b.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    resumo = `PDF${paginas ? `, ${paginas} página${paginas > 1 ? "s" : ""}` : ""}`;
    if (b.length > 30 * 1024 * 1024) throw new AnexoInvalido("PDF grande demais");
  } else {
    texto = b.toString("utf8");
    resumo = `texto, ${texto.split("\n").length} linhas`;
  }
  const id = randomUUID();
  mkdirSync(PASTA_ANEXOS, { recursive: true });
  const caminho = caminhoDoAnexo(id, t.ext);
  writeFileSync(caminho, dados);
  await q(
    `INSERT INTO atlas.anexos (id, nome, tipo, categoria, ext, bytes, sha256, texto, resumo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, nome, t.mime, t.categoria, t.ext, dados.length, createHash("sha256").update(dados).digest("hex"), texto, resumo]);
  return { id, nome, tipo: t.mime, categoria: t.categoria, bytes: dados.length, resumo };
}

/** Confere antes de criar a missão: ids válidos, existentes e ainda não usados. */
export async function conferirAnexos(ids: unknown): Promise<void> {
  const lista = Array.isArray(ids) ? ids.map(String) : [];
  if (!lista.length) return;
  if (lista.length > MAX_POR_MENSAGEM) throw new AnexoInvalido(`no máximo ${MAX_POR_MENSAGEM} anexos por mensagem`);
  if (lista.some((x) => !UUID.test(x))) throw new AnexoInvalido("anexo inválido");
  const [{ n }] = await q<any>(`SELECT count(*)::int AS n FROM atlas.anexos WHERE id = ANY($1::uuid[]) AND missao_id IS NULL`, [lista]);
  if (n !== new Set(lista).size) throw new AnexoInvalido("algum anexo não existe ou já foi usado em outra mensagem; anexe de novo");
}

/** Nome, resumo e tipo, para a lista no texto e para a transmissão. */
export async function resumoDosAnexos(ids: string[]): Promise<Array<{ id: string; nome: string; resumo: string; tipo: string; categoria: string }>> {
  if (!ids.length) return [];
  const rows = await q<any>(`SELECT id, nome, resumo, tipo, categoria FROM atlas.anexos WHERE id = ANY($1::uuid[])`, [ids]);
  const por = new Map(rows.map((r) => [String(r.id), r]));
  return ids.map((id) => por.get(id)).filter(Boolean).map((r: any) => ({ id: String(r.id), nome: r.nome, resumo: r.resumo ?? "", tipo: r.tipo, categoria: r.categoria }));
}

/** Liga os anexos (ainda soltos) a uma missão. Recusa id desconhecido, já usado ou excesso. */
export async function vincularAnexos(ids: unknown, missaoId: number, fase: "pedido" | "intervencao"): Promise<string[]> {
  const lista = Array.isArray(ids) ? ids.map(String) : [];
  if (!lista.length) return [];
  if (lista.length > MAX_POR_MENSAGEM) throw new AnexoInvalido(`no máximo ${MAX_POR_MENSAGEM} anexos por mensagem`);
  if (lista.some((x) => !UUID.test(x))) throw new AnexoInvalido("anexo inválido");
  const r = await q<any>(
    `UPDATE atlas.anexos SET missao_id=$2, fase=$3, vinculado_em=now() WHERE id = ANY($1::uuid[]) AND missao_id IS NULL RETURNING id`,
    [lista, missaoId, fase]);
  if (r.length !== lista.length) throw new AnexoInvalido("algum anexo não existe ou já foi usado em outra mensagem; anexe de novo");
  return lista;
}

/** Os anexos prontos para o motor, na ordem em que foram dados. */
export async function anexosProntos(ids: string[]): Promise<AnexoPronto[]> {
  if (!ids.length) return [];
  const rows = await q<any>(`SELECT * FROM atlas.anexos WHERE id = ANY($1::uuid[])`, [ids]);
  const por = new Map(rows.map((r) => [String(r.id), r]));
  const out: AnexoPronto[] = [];
  for (const id of ids) {
    const a = por.get(id);
    if (!a) continue;
    const arq = caminhoDoAnexo(id, a.ext);
    if (a.categoria === "imagem") out.push({ tipo: "imagem", nome: a.nome, mime: a.tipo, base64: readFileSync(arq).toString("base64") });
    else if (a.categoria === "pdf") out.push({ tipo: "pdf", nome: a.nome, base64: readFileSync(arq).toString("base64"), texto: a.texto });
    else out.push({ tipo: "texto", nome: a.nome, texto: cortarTexto(a.texto ?? ""), resumo: a.resumo ?? "" });
  }
  return out;
}

/** Lista que vai no texto da mensagem: o agente sabe o que recebeu e o id para ler_anexo. Pura, testada. */
export function listaDeAnexos(as: Array<{ id?: string; nome: string; resumo?: string; tipo: string }>): string {
  if (!as.length) return "";
  return `\n\nAnexos enviados pelo operador:\n${as.map((a) => `- ${a.nome}${a.resumo ? ` (${a.resumo})` : ` (${a.tipo})`}${a.id ? ` [id ${a.id}]` : ""}`).join("\n")}`;
}

/** Blocos de conteúdo da mensagem para o Claude (Agent SDK / Messages API). Pura, testada. */
export function blocosClaude(texto: string, anexos: AnexoPronto[]): any[] | string {
  if (!anexos.length) return texto;
  const blocos: any[] = [{ type: "text", text: texto }];
  for (const a of anexos) {
    if (a.tipo === "imagem") blocos.push({ type: "image", source: { type: "base64", media_type: a.mime, data: a.base64 } });
    else if (a.tipo === "pdf") blocos.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.base64 }, title: a.nome });
    else blocos.push({ type: "text", text: `### Anexo: ${a.nome} (${a.resumo})\n${a.texto}` });
  }
  return blocos;
}

/** Para motor sem imagem: tudo vira texto, com aviso das imagens. Pura, testada. */
export function textoComAnexos(texto: string, anexos: AnexoPronto[]): string {
  if (!anexos.length) return texto;
  const partes = anexos.map((a) =>
    a.tipo === "imagem" ? `### Anexo: ${a.nome}\n(imagem: este motor não lê imagens; peça ao operador para descrever ou use o motor Claude)`
      : a.tipo === "pdf" ? `### Anexo: ${a.nome} (PDF, texto extraído)\n${cortarTexto(a.texto ?? "(sem texto extraível)")}`
      : `### Anexo: ${a.nome} (${a.resumo})\n${a.texto}`);
  return `${texto}\n\n${partes.join("\n\n")}`;
}

/** Trecho de um anexo de texto (ferramenta ler_anexo). */
export async function lerTrecho(id: string, inicio = 1, linhas = 400, missaoId?: number | null) {
  if (!UUID.test(id)) throw new AnexoInvalido("anexo inválido");
  const [a] = await q<any>(`SELECT nome, texto, missao_id FROM atlas.anexos WHERE id=$1`, [id]);
  if (!a || a.texto == null) throw new AnexoInvalido("anexo sem texto (imagem ou não encontrado)");
  if (missaoId && a.missao_id && Number(a.missao_id) !== Number(missaoId)) throw new AnexoInvalido("este anexo é de outra missão");
  const ls = String(a.texto).split("\n");
  const i = Math.max(1, Math.floor(inicio)), n = Math.min(2000, Math.max(1, Math.floor(linhas)));
  return { nome: a.nome, total_linhas: ls.length, de: i, ate: Math.min(ls.length, i + n - 1), texto: ls.slice(i - 1, i - 1 + n).join("\n") };
}

/** Retenção: apaga anexos de missões antigas e os soltos (nunca usados) com mais de 2 dias. */
export async function purgarAnexos(dias = 90): Promise<number> {
  const velhos = await q<any>(
    `DELETE FROM atlas.anexos a WHERE (a.missao_id IS NULL AND a.criado_em < now() - interval '2 days')
        OR a.criado_em < now() - make_interval(days => $1) RETURNING id, ext`, [dias]);
  for (const v of velhos) { try { rmSync(caminhoDoAnexo(String(v.id), v.ext), { force: true }); } catch { /* já não existe */ } }
  return velhos.length;
}

export const existeAnexo = (id: string, e: string) => existsSync(caminhoDoAnexo(id, e));
