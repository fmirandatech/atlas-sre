/**
 * Escrita no diário em Markdown do pacote, só pelo núcleo: no fim de uma missão e depois de um clique do
 * operador (postar comentário, aprovar encaminhamento, abrir chamado de alerta). Histórico de chamado só
 * acrescenta; a nota da missão só reescreve a dela. Nunca escreve fora da pasta do diário e nunca derruba
 * a ação que já deu certo.
 */
import { closeSync, constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, relative, sep } from "node:path";
import { dentroDoDiario, type MapaDiario } from "./mapa.ts";
import { anexarEntrada, chamadosDaMissao, entradaChamado, linhaDeEvento, notaChamadoNova, notaDaMissao, type Evento, type MissaoFim } from "./formato.ts";

type Q = (sql: string, p?: unknown[]) => Promise<any[]>;
const CHAVE = /^[A-Z][A-Z0-9]{1,15}-\d{1,7}$/;
const ehLink = (arq: string) => { try { return lstatSync(arq).isSymbolicLink(); } catch { return false; } };

/** Cria os diretórios até `dir`, um nível por vez, recusando symlink em qualquer nível (nada é criado fora). */
function garantirDiretorio(m: MapaDiario, dir: string) {
  if (!existsSync(m.raiz)) {
    const base = dirname(m.raiz);
    if (!existsSync(base) || lstatSync(base).isSymbolicLink()) throw new Error("a pasta do diário não tem onde ser criada");
    mkdirSync(m.raiz);
  }
  let atual = m.raiz;
  for (const parte of relative(m.raiz, dir).split(sep).filter(Boolean)) {
    atual = `${atual}${sep}${parte}`;
    if (existsSync(atual) || ehLink(atual)) { const st = lstatSync(atual); if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`fora do diário: ${atual}`); }
    else mkdirSync(atual);
  }
}

/** Escrita atômica: temporário com nome único criado com O_EXCL|O_NOFOLLOW (não segue symlink plantado) e rename. */
function escreverAtomico(m: MapaDiario, arq: string, texto: string) {
  if (!dentroDoDiario(m, arq.slice(m.raiz.length + 1)) || ehLink(arq)) throw new Error(`fora do diário: ${arq}`);
  garantirDiretorio(m, dirname(arq));
  const tmp = `${arq}.${process.pid}.${randomBytes(6).toString("hex")}.atlas-tmp`;
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644);
  try { writeSync(fd, texto); } finally { closeSync(fd); }
  try { renameSync(tmp, arq); } catch (e) { try { unlinkSync(tmp); } catch { /* já foi */ } throw e; }
}

/** Trava por arquivo entre processos (core, web, CLI): <arq>.lock criado com O_EXCL; trava velha (>10 s) é removida. */
function comTrava<T>(arq: string, f: () => T): T {
  const trava = `${arq}.lock`;
  const espera = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; ; i++) {
    try { closeSync(openSync(trava, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)); break; }
    catch (e: any) {
      if (e?.code !== "EEXIST") throw e;
      try { if (Date.now() - statSync(trava).mtimeMs > 10_000) { unlinkSync(trava); continue; } } catch { continue; }
      if (i > 400) throw new Error(`o histórico ${arq} está travado por outro processo`);
      Atomics.wait(espera, 0, 0, 10);
    }
  }
  try { return f(); } finally { try { unlinkSync(trava); } catch { /* já foi */ } }
}

/** Acrescenta ao histórico de <chamados>/<CHAVE>.md (cria a nota se não existir). Caminho relativo ao diário, ou null. */
export function anexarAoChamado(m: MapaDiario, urlChamado: (k: string) => string, chave: string, entrada: string, host: string | null = null): string | null {
  if (!CHAVE.test(chave)) return null;
  const arq = dentroDoDiario(m, m.chamados, `${chave}.md`);
  if (!arq || ehLink(arq)) return null;
  try {
    garantirDiretorio(m, dirname(arq));
    comTrava(arq, () => {
      const atual = existsSync(arq) ? readFileSync(arq, "utf8") : notaChamadoNova(chave, urlChamado(chave), host);
      escreverAtomico(m, arq, anexarEntrada(atual, entrada));
    });
  } catch { return null; }
  return `${m.pasta_vault}/${m.chamados}/${chave}.md`;
}

/** Clique do operador: registra no chamado, sem nunca lançar. */
export function registrarEvento(m: MapaDiario, urlChamado: (k: string) => string, chave: string, e: Evento, host: string | null = null): void {
  try { if (!anexarAoChamado(m, urlChamado, chave, linhaDeEvento(e), host)) console.error(`diário: não registrei ${e.tipo} em ${chave}`); }
  catch (err: any) { console.error(`diário: não registrei ${e.tipo} em ${chave}: ${err?.message ?? err}`); }
}

/** Nota da missão (<sessoes>/) e entrada nos chamados dela. Continuar a missão reescreve a mesma nota. */
export async function registrarMissao(m: MapaDiario, q: Q, urlChamado: (k: string) => string, missao: MissaoFim): Promise<string | null> {
  const [ja] = await q(`SELECT caminho FROM atlas.notas_obsidian WHERE missao_id=$1`, [missao.id]);
  const nomeExistente = ja?.caminho ? String(ja.caminho).split("/").pop()! : null;
  const anexos = await q(`SELECT nome, resumo FROM atlas.anexos WHERE missao_id=$1 ORDER BY criado_em`, [missao.id]).catch(() => []);
  let { nome, md } = notaDaMissao({ ...missao, anexos }, nomeExistente);
  // Sem registro desta missão, um arquivo com o mesmo nome que não é a nota dela não é sobrescrito: ganha sufixo.
  const ehDela = (a: string) => { try { const t = readFileSync(a, "utf8"); return /^plataforma: atlas$/m.test(t) && new RegExp(`^missao: ${missao.id}$`, "m").test(t); } catch { return false; } };
  for (let n = 2; !nomeExistente && n < 20; n++) {
    const a = dentroDoDiario(m, m.sessoes, nome);
    if (!a || !existsSync(a) || ehDela(a)) break;
    nome = nome.replace(/( \(\d+\))?\.md$/, ` (${n}).md`);
  }
  const arq = dentroDoDiario(m, m.sessoes, nome);
  if (!arq) return null;
  escreverAtomico(m, arq, md);
  const caminho = `${m.pasta_vault}/${m.sessoes}/${nome}`;
  await q(`INSERT INTO atlas.notas_obsidian (missao_id, caminho) VALUES ($1,$2)
           ON CONFLICT (missao_id) DO UPDATE SET caminho=EXCLUDED.caminho, atualizado_em=now()`, [missao.id, caminho]);
  for (const k of chamadosDaMissao(missao)) anexarAoChamado(m, urlChamado, k, entradaChamado(missao, nome));
  return caminho;
}

/** A nota do chamado para o contexto do follow-up (como entrava pelo gancho do legado). */
export function notaDoChamado(m: MapaDiario, chave: string): string | null {
  if (!CHAVE.test(chave)) return null;
  const arq = dentroDoDiario(m, m.chamados, `${chave}.md`);
  const corta = (s: string, n: number) => (s.length > n ? s.slice(0, n) + " …(cortado)" : s);
  const rel = `${m.pasta_vault}/${m.chamados}/${chave}.md`;
  return `Nota do diário (${rel}): ${arq && existsSync(arq) && !ehLink(arq) ? "\n" + corta(readFileSync(arq, "utf8"), 4000) : "não existe"}`;
}

/** O diário desta instância (mapa + link do chamado), configurando o formato; null sem diario: no pacote. */
export async function diarioDoPacote(): Promise<{ mapa: MapaDiario; url: (k: string) => string } | null> {
  const { pastaDaMissao } = await import("../motores/ambiente.ts");
  const { lerMapaDiario } = await import("./mapa.ts");
  const pasta = pastaDaMissao();
  let mapa: MapaDiario | null = null;
  try { mapa = lerMapaDiario(pasta); } catch (e: any) { console.error(`diário: ${e.message}`); }
  if (!mapa) return null;
  const { lerMapaChamados } = await import("../chamados/mapeamento.ts");
  const { atlasConfig } = await import("../configuracao.ts");
  const { configurarFormato } = await import("./formato.ts");
  configurarFormato({ operador: atlasConfig.operador, sistema: mapa.sistema, fuso: mapa.fuso });
  let modelo = "{chave}";
  try { modelo = lerMapaChamados(pasta)?.url ?? modelo; } catch { /* sem mapa de chamados: só a chave */ }
  return { mapa, url: (k) => modelo.replace("{chave}", k) };
}
