/**
 * Do log do job à assinatura da falha. Funções puras, testadas.
 *  limparLog       tira cor, marcadores de seção e o carimbo de hora do GitLab 17+ ("2026-..Z 01E ")
 *  mascararSegredos troca token, senha e cabeçalho de autorização por ***
 *  linhaDeErro     a linha que explica a falha (stderr e palavras de erro têm prioridade)
 *  normalizar      tira o que muda a cada execução (números, hashes, IPs, caminhos, ref e projeto)
 */
import { createHash } from "node:crypto";

const RE_ANSI = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g;
const RE_SECAO = /section_(?:start|end):\d+:[A-Za-z0-9_.-]+(?:\[[^\]]*\])?\r?/g;
const RE_CARIMBO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z \d{2}([OE])\+?/;
/** GitHub Actions: carimbo sem stream; o erro vem marcado com ##[error]. */
const RE_CARIMBO_GH = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z /;

export interface LinhaLog { texto: string; erro: boolean }

export function limparLog(bruto: string): LinhaLog[] {
  // 1) Junta as continuações do log com carimbo (GitLab 17+): "…Z 00O+" continua a linha anterior,
  //    e é comum o código de cor ficar partido entre os pedaços.
  const juntas: LinhaLog[] = [];
  for (const l0 of String(bruto ?? "").split(/\r?\n/)) {
    const m = l0.match(RE_CARIMBO);
    if (!m) {
      const gh = l0.match(RE_CARIMBO_GH);
      let t = gh ? l0.slice(gh[0].length) : l0;
      const erro = /^##\[error\]/.test(t);
      t = t.replace(/^##\[(?:error|warning|notice|debug)\]/, "");
      if (/^##\[(?:group|endgroup)\]/.test(t)) t = t.replace(/^##\[(?:group|endgroup)\]/, "");
      juntas.push({ texto: t, erro });
      continue;
    }
    const resto = l0.slice(m[0].length).replace(/^ /, "");
    if (m[0].endsWith("+") && juntas.length) juntas[juntas.length - 1].texto += resto;
    else juntas.push({ texto: resto, erro: m[1] === "E" });
  }
  // 2) Tira cor e marcadores de seção; de cada linha com \r fica o último quadro (barra de progresso).
  const out: LinhaLog[] = [];
  for (const j of juntas) {
    const partes = j.texto.replace(RE_ANSI, "").replace(RE_SECAO, "").split("\r");
    const l = (partes.filter((x) => x.trim()).pop() ?? "").replace(/\s+$/, "");
    if (l.trim()) out.push({ texto: l, erro: j.erro });
  }
  return out;
}

const SEGREDOS: Array<[RegExp, string]> = [
  [/\b(glpat|gldt|glrt|glptt|ghp|gho|ghs|github_pat)[-_][A-Za-z0-9_-]{10,}/g, "$1-***"],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, "$1***"],
  [/(authorization|private-token|x-api-key|cookie)(\s*[:=]\s*)(bearer\s+|basic\s+)?\S+/gi, "$1$2$3***"],
  [/((?:pass(?:word)?|passwd|senha|secret|token|api[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1***"],
  [/(\/\/[^:/\s@]+:)[^@\s/]+@/g, "$1***@"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "<chave privada>"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, "<jwt>"],
];
export function mascararSegredos(t: string): string {
  let s = String(t ?? "");
  for (const [re, sub] of SEGREDOS) s = s.replace(re, sub);
  return s;
}

/** Linhas do runner que não explicam nada (limpeza, cache, artefatos, o próprio "Job failed"). */
const RUIDO = /^(ERROR: Job failed|Process completed with exit code|Post job cleanup|Cleaning up orphan processes|Cleaning up|Uploading artifacts|Saving cache|Creating cache|Not uploading cache|Skipping Git|Running after_script|Running after script|Job succeeded|(?:WARNING: )?(?:Failed to (?:extract|create|download) cache|Uploading|Skipping|Cache|No files)|Checking cache|Downloading cache|Restoring cache|Successfully extracted cache|No URL provided, cache will not be|Executing "step_script"|Using effective pull policy|Using docker image|Pulling docker image|Running on runner-|Running with gitlab-runner|Preparing the "|Preparing environment|Getting source from Git|Fetching changes|Checking out [0-9a-f]+|Removing |\$ )/i;
const PALAVRA_ERRO = /\b(error|erro|fatal|failed|failure|falh|denied|negad|exception|panic|not found|no such file|não existe|nao existe|refused|timed? ?out|unauthorized|forbidden|killed|cannot|could not|unable to|invalid)\b/i;

/** A linha que melhor explica a falha, olhando de trás para frente nas últimas linhas úteis. */
export function linhaDeErro(linhas: LinhaLog[], janela = 80): string {
  let fim = linhas.length;
  for (let i = linhas.length - 1; i >= 0; i--) if (/^(ERROR: Job failed|Process completed with exit code)/i.test(linhas[i].texto.trim())) { fim = i; break; }
  const uteis = linhas.slice(Math.max(0, fim - janela), fim).filter((l) => !RUIDO.test(l.texto.trim()));
  const achar = (f: (l: LinhaLog) => boolean) => { for (let i = uteis.length - 1; i >= 0; i--) if (f(uteis[i])) return uteis[i].texto.trim(); return null; };
  const comando = (() => { for (let i = fim - 1; i >= Math.max(0, fim - janela); i--) if (/^\$ /.test(linhas[i].texto.trim())) return linhas[i].texto.trim().replace(/\s*# collapsed multi-line command$/, ""); return null; })();
  return achar((l) => PALAVRA_ERRO.test(l.texto) && !/^\s*at\s/.test(l.texto))
    ?? achar((l) => l.erro && !/^\s*at\s/.test(l.texto))
    // Nada impresso depois do comando: o próprio comando é a pista.
    ?? (comando ? `o comando saiu com erro sem mensagem: ${comando.slice(2, 200)}` : null)
    ?? achar(() => true)
    ?? (linhas.at(-1)?.texto.trim() ?? "");
}

export function normalizar(linha: string, o: { ref?: string | null; projeto?: string | null } = {}): string {
  let s = String(linha ?? "");
  const tira = (v: string | null | undefined, por: string) => { if (v && v.length >= 3) s = s.split(v).join(por); };
  tira(o.ref, "<ref>");
  tira(o.projeto, "<projeto>");
  s = s
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\bsha256:[0-9a-f]{12,}\b/gi, "<digest>")
    .replace(/\b[0-9a-f]{7,64}\b/gi, (h) => (/[a-f]/i.test(h) && /\d/.test(h) ? "<hash>" : h))
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "<ip>")
    .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?Z?/g, "<data>")
    .replace(/(?:\/[\w.@+-]+){2,}\/?/g, (p) => (p.startsWith("//") ? p : "<path>"))
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim();
  return s.slice(0, 300);
}

export const hashDe = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 16);

/** Fim do log, limpo e sem segredo, para guardar e mostrar (até `maxBytes`). */
export function trechoParaGuardar(linhas: LinhaLog[], maxBytes = 8192): string {
  const out: string[] = [];
  let n = 0;
  for (let i = linhas.length - 1; i >= 0 && n < maxBytes; i--) { const t = mascararSegredos(linhas[i].texto); out.unshift(t); n += t.length + 1; }
  const s = out.join("\n");
  return s.length > maxBytes ? s.slice(s.length - maxBytes) : s;
}
