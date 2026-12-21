/**
 * Terminais conectados à conta (a LLM do terminal opera o Atlas com os acessos da pessoa, pelo programa atlas).
 * Conectar: o programa pede um código; a pessoa, já logada, digita o código na tela; o programa troca o segredo de
 * troca pela chave, uma vez só. No banco, só o SHA-256 da chave e do segredo de troca.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";
import type { Conta, Q } from "./contas.ts";

export const PRAZO_CONEXAO_MS = 10 * 60_000;
export const DIAS_SEM_USO = 90;
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // sem 0/O e 1/I
const sha = (s: string) => createHash("sha256").update(s).digest();

export function novoCodigo(): string {
  const c = Array.from({ length: 6 }, () => ALFABETO[randomInt(ALFABETO.length)]).join("");
  return `${c.slice(0, 3)}-${c.slice(3)}`;
}

/** O código como a pessoa digitou (minúsculas, espaço, sem hífen) no formato guardado; null se não pode ser um código. */
export function normalizarCodigo(v: unknown): string | null {
  const s = String(v ?? "").toUpperCase().replace(/[\s-]/g, "");
  if (s.length !== 6 || [...s].some((x) => !ALFABETO.includes(x))) return null;
  return `${s.slice(0, 3)}-${s.slice(3)}`;
}

export function formatoDaChave(): { chave: string; hash: Buffer } {
  const chave = `atl_${randomBytes(32).toString("base64url")}`;
  return { chave, hash: sha(chave) };
}
export function hashDaChave(chave: unknown): Buffer | null {
  const s = String(chave ?? "");
  return /^atl_[A-Za-z0-9_-]{43}$/.test(s) ? sha(s) : null;
}

// O nome aparece no cartão e em Configuração › Terminais: nada invisível nem de direção, que mudaria o que se lê.
const nomeValido = (v: unknown) => String(v ?? "").replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu, "").trim().slice(0, 60) || "terminal";

export async function criarConexao(q: Q, nome: unknown, ip: string): Promise<{ codigo: string; troca: string; expira_em: string }> {
  const troca = randomBytes(32).toString("base64url");
  for (let i = 0; ; i++) {
    const codigo = novoCodigo();
    try {
      const [r] = await q(`INSERT INTO entrada.conexoes (codigo, troca_hash, nome, ip, expira_em) VALUES ($1,$2,$3,$4, now() + $5::interval) RETURNING expira_em`,
        [codigo, sha(troca), nomeValido(nome), ip, `${PRAZO_CONEXAO_MS / 1000} seconds`]);
      await q(`DELETE FROM entrada.conexoes WHERE expira_em < now() - interval '1 day'`);
      return { codigo, troca, expira_em: new Date(r.expira_em).toISOString() };
    } catch (e: any) { if (e?.code !== "23505" || i > 5) throw e; }   // código repetido: sorteia outro
  }
}

/** O que a pessoa vê antes de confirmar: o nome que o programa deu, de onde pediu e quando. Não consome o código. */
export async function verConexao(q: Q, codigo: unknown): Promise<{ nome: string; ip: string | null; criada_em: string } | null> {
  const c = normalizarCodigo(codigo);
  if (!c) return null;
  const [r] = await q(`SELECT nome, ip, criada_em FROM entrada.conexoes WHERE codigo=$1 AND conta IS NULL AND expira_em > now()`, [c]);
  return r ? { nome: r.nome, ip: r.ip ?? null, criada_em: new Date(r.criada_em).toISOString() } : null;
}

/** A pessoa logada confirma o código. Devolve o nome do terminal, ou null (errado, vencido ou já usado). */
export async function confirmarConexao(q: Q, conta: string, codigo: unknown): Promise<string | null> {
  const c = normalizarCodigo(codigo);
  if (!c) return null;
  const [r] = await q(`UPDATE entrada.conexoes SET conta=$1, confirmada_em=now() WHERE codigo=$2 AND conta IS NULL AND expira_em > now() RETURNING nome`, [conta, c]);
  return r?.nome ?? null;
}

/** O programa troca o segredo de troca pela chave: uma vez só, depois da confirmação, dentro do prazo. */
export async function trocar(q: Q, troca: unknown): Promise<{ estado: "esperando" | "pronta" | "invalida"; chave?: string; conta?: string }> {
  const h = /^[A-Za-z0-9_-]{43}$/.test(String(troca ?? "")) ? sha(String(troca)) : null;
  if (!h) return { estado: "invalida" };
  const [r] = await q(`UPDATE entrada.conexoes SET entregue=true WHERE troca_hash=$1 AND conta IS NOT NULL AND NOT entregue AND expira_em > now() - interval '5 minutes' RETURNING conta, nome`, [h]);
  if (!r) {
    const [p] = await q(`SELECT 1 FROM entrada.conexoes WHERE troca_hash=$1 AND conta IS NULL AND expira_em > now()`, [h]);
    return { estado: p ? "esperando" : "invalida" };
  }
  const { chave, hash } = formatoDaChave();
  await q(`INSERT INTO entrada.terminais (hash, conta, nome) VALUES ($1,$2,$3)`, [hash, r.conta, r.nome]);
  return { estado: "pronta", chave, conta: r.conta };
}

/** A conta da chave, se a chave vale e a conta está ativa. Marca o uso. */
export async function contaDaChave(q: Q, chave: unknown): Promise<{ conta: Conta; terminal: string } | null> {
  const h = hashDaChave(chave);
  if (!h) return null;
  const [r] = await q(
    `UPDATE entrada.terminais t SET usado_em=now() FROM entrada.contas c
      WHERE t.hash=$1 AND c.nome=t.conta AND c.ativa AND t.revogado_em IS NULL AND t.usado_em > now() - make_interval(days => $2)
      RETURNING c.nome, c.papel, c.pacotes, c.ativa, t.nome AS terminal`, [h, DIAS_SEM_USO]);
  return r ? { conta: { nome: r.nome, papel: r.papel, pacotes: r.pacotes ?? [], ativa: r.ativa }, terminal: r.terminal } : null;
}

export async function listarTerminais(q: Q, conta: string): Promise<{ id: number; nome: string; criado_em: string; usado_em: string }[]> {
  return (await q(`SELECT id, nome, criado_em, usado_em FROM entrada.terminais WHERE conta=$1 AND revogado_em IS NULL AND usado_em > now() - make_interval(days => $2) ORDER BY usado_em DESC`, [conta, DIAS_SEM_USO]))
    .map((r: any) => ({ id: Number(r.id), nome: r.nome, criado_em: new Date(r.criado_em).toISOString(), usado_em: new Date(r.usado_em).toISOString() }));
}

/** Cada conta só revoga os próprios terminais. */
export async function revogarTerminal(q: Q, conta: string, id: number): Promise<boolean> {
  return (await q(`UPDATE entrada.terminais SET revogado_em=now() WHERE id=$1 AND conta=$2 AND revogado_em IS NULL RETURNING id`, [id, conta])).length > 0;
}

/** O próprio terminal se desconecta (atlas desconectar). */
export async function revogarChave(q: Q, chave: unknown): Promise<boolean> {
  const h = hashDaChave(chave);
  return !!h && (await q(`UPDATE entrada.terminais SET revogado_em=now() WHERE hash=$1 AND revogado_em IS NULL RETURNING id`, [h])).length > 0;
}

export async function revogarTerminaisDe(q: Q, conta: string): Promise<void> {
  await q(`UPDATE entrada.terminais SET revogado_em=now() WHERE conta=$1 AND revogado_em IS NULL`, [conta]);
}
