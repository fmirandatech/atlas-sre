/**
 * Segredo da entrada por pacote: ~/.config/atlas/entrada-<id>.segredo (32 bytes em hex, modo 600).
 * A entrada manda o segredo em X-Atlas-Entrada em toda chamada repassada; um pacote "atrás da entrada"
 * recusa a chamada que não o traz. Assim as portas internas não servem de atalho para pular o login.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { randomBytes, timingSafeEqual } from "node:crypto";

const DIR = () => process.env.ATLAS_SEGREDOS_DIR || join(homedir(), ".config", "atlas");
export const arquivoDoSegredo = (id: string) => join(DIR(), `entrada-${id}.segredo`);

/** O segredo do pacote; com `criar`, gera quando não existe. Sem arquivo (e sem criar), null. */
export function segredoDoPacote(id: string, criar: boolean): string | null {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(id)) throw new Error(`id de pacote inválido: ${id}`);
  const arq = arquivoDoSegredo(id);
  if (existsSync(arq)) {
    const s = readFileSync(arq, "utf8").trim();
    return /^[0-9a-f]{64}$/.test(s) ? s : null;
  }
  if (!criar) return null;
  mkdirSync(dirname(arq), { recursive: true, mode: 0o700 });
  const s = randomBytes(32).toString("hex");
  writeFileSync(arq, s + "\n", { mode: 0o600, flag: "wx" });
  chmodSync(arq, 0o600);
  return s;
}

/** Comparação em tempo constante; nunca lança. */
export function confere(recebido: string | string[] | undefined, segredo: string | null): boolean {
  if (!segredo || typeof recebido !== "string") return false;
  const a = Buffer.from(recebido), b = Buffer.from(segredo);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** O segredo deste pacote, lido quando existir (a entrada pode criá-lo depois que o pacote subiu). */
export function segredoPreguicoso(id: string | undefined): () => string | null {
  let s: string | null = null;
  return () => (s ??= id ? segredoDoPacote(id, false) : null);
}
