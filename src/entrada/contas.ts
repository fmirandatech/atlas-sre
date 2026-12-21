/**
 * Contas e sessões da entrada única.
 * - Senha: scrypt (N=16384, r=8, p=1, chave de 64 bytes, sal de 16), mínimo de 12 caracteres.
 * - Sessão: 32 bytes aleatórios no cookie; no banco, só o SHA-256. 12 h sem uso, ou 30 dias com "manter conectado".
 * - Tentativas: 5 erradas por chave (conta ou IP) em 15 min bloqueiam por 15 min (em memória).
 */
import { aplicarNoPacote, type PreferenciasConta } from "./preferencias.ts";
import { scrypt, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { BlockList, isIP } from "node:net";

export type Q = <T = any>(sql: string, params?: any[]) => Promise<T[]>;
export interface Conta { nome: string; papel: "admin" | "operador"; pacotes: string[]; ativa: boolean }

const N = 16384, R = 8, P = 1, TAM = 64;
const derivar = (senha: string, sal: Buffer, n = N, r = R, p = P) =>
  new Promise<Buffer>((ok, erro) => scrypt(senha.normalize("NFC"), sal, TAM, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? erro(e) : ok(k)));

export async function hashSenha(senha: string): Promise<string> {
  const sal = randomBytes(16);
  return `scrypt$${N}$${R}$${P}$${sal.toString("base64")}$${(await derivar(senha, sal)).toString("base64")}`;
}

export async function conferirSenha(senha: string, hash: string): Promise<boolean> {
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/.exec(hash);
  if (!m) return false;
  const esperado = Buffer.from(m[5], "base64");
  if (esperado.length !== TAM) return false;
  const k = await derivar(senha, Buffer.from(m[4], "base64"), Number(m[1]), Number(m[2]), Number(m[3]));
  return timingSafeEqual(k, esperado);
}

export function validarSenha(senha: string): string | null {
  return [...String(senha ?? "")].length < 12 ? "a senha precisa ter pelo menos 12 caracteres" : null;
}

const JANELA = 15 * 60_000, LIMITE = 5;
export class Tentativas {
  erros = new Map<string, number[]>();
  bloqueios = new Map<string, number>();
  registrarErro(chave: string, agora = Date.now()): void {
    const lista = (this.erros.get(chave) ?? []).filter((t) => agora - t < JANELA);
    lista.push(agora);
    this.erros.set(chave, lista);
    if (lista.length >= LIMITE) { this.bloqueios.set(chave, agora + JANELA); this.erros.delete(chave); }
    if (this.erros.size > 10_000) this.erros.clear();
  }
  bloqueado(chave: string, agora = Date.now()): boolean {
    const ate = this.bloqueios.get(chave);
    if (ate === undefined) return false;
    if (agora > ate) { this.bloqueios.delete(chave); return false; }
    return true;
  }
}

/** Diz se uma conexão vem de um proxy confiável, pelo endereço dela. */
export type ConfiaEm = (endereco: string | undefined) => boolean;

const VAR_PROXY = "ATLAS_ENTRADA_PROXY_CONFIAVEL";

/**
 * Os proxies em que a entrada confia (ATLAS_ENTRADA_PROXY_CONFIAVEL, issue #19). "1" é a própria máquina
 * (127.0.0.0/8 e ::1), onde fica o Caddy do exemplo. Uma lista de endereços ou faixas, separados por vírgula
 * (192.0.2.10, 198.51.100.0/24), acrescenta o proxy de outra máquina. Vazio ou "0": nenhum.
 * Os X-Forwarded-* só valem quando a conexão vem de um desses endereços; de outro, valem o endereço e o
 * protocolo da própria conexão. Um valor que não é endereço nem faixa lança o erro: a entrada não sobe. Pura.
 */
export function proxiesConfiaveis(texto: string | undefined): ConfiaEm | null {
  const bruto = String(texto ?? "").trim();
  if (bruto === "" || bruto === "0") return null;
  const lista = new BlockList();
  lista.addSubnet("127.0.0.0", 8, "ipv4");
  lista.addAddress("::1", "ipv6");
  for (const item of bruto.split(",").map((x) => x.trim())) {
    if (item === "1") continue;
    const [end, bits, ...resto] = item.split("/");
    const v = isIP(end ?? "");
    const max = v === 4 ? 32 : 128;
    const n = bits === undefined ? max : /^\d{1,3}$/.test(bits) ? Number(bits) : -1;
    if (!v || resto.length || n < 0 || n > max) {
      throw new Error(`${VAR_PROXY}: "${item}" não é um endereço nem uma faixa (como 192.0.2.10 ou 192.0.2.0/24). Use 1 para o proxy na própria máquina, ou o endereço do proxy; separe vários por vírgula.`);
    }
    lista.addSubnet(end, n, v === 4 ? "ipv4" : "ipv6");
  }
  return (endereco) => {
    const a = String(endereco ?? "");
    const v = isIP(a);
    return v !== 0 && lista.check(a, v === 4 ? "ipv4" : "ipv6");
  };
}

/** A entrada aberta à rede confiando só em proxy da própria máquina: o proxy de fora vira o IP de todos. Pura. */
export function avisoDoProxy(endereco: string, texto: string | undefined): string | null {
  const daRede = endereco.split(",").map((x) => x.trim()).filter((x) => x && !["127.0.0.1", "::1", "localhost"].includes(x));
  if (!daRede.length || String(texto ?? "").trim() !== "1") return null;
  return `a entrada escuta em ${daRede.join(", ")}, mas só confia nos cabeçalhos de um proxy na própria máquina. Se o proxy fica em outra máquina, ponha em ~/.config/atlas/entrada.env ${VAR_PROXY}=<endereço do proxy>; sem isso, o bloqueio de tentativas de login conta todos os acessos como vindos do proxy.`;
}

/**
 * IP de quem pediu. Com a conexão vinda de um proxy confiável (Caddy, Traefik), o último endereço do
 * X-Forwarded-For: é o que o proxy acrescentou. Os anteriores vêm do cliente e podem ser inventados para escapar
 * do bloqueio de tentativas. De outra conexão, sem proxy, ou com o último vazio, vale o endereço da conexão.
 */
export function ipDoPedido(req: IncomingMessage, confia: ConfiaEm | null): string {
  const conexao = req.socket?.remoteAddress ?? "";
  if (confia?.(conexao)) {
    const ultimo = String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)?.trim();
    if (ultimo) return ultimo;
  }
  return conexao;
}

const NOME = /^[a-z][a-z0-9._-]{1,39}$/;
const hashDaSessao = (id: string) => createHash("sha256").update(id).digest();
const linha = (r: any): Conta => ({ nome: r.nome, papel: r.papel, pacotes: r.pacotes ?? [], ativa: r.ativa });

export async function criarConta(q: Q, d: { nome: string; senha: string; papel: "admin" | "operador"; pacotes: string[] }): Promise<void> {
  if (!NOME.test(d.nome)) throw new Error("nome de conta inválido: use letras minúsculas, números, ponto, hífen ou sublinhado (2 a 40)");
  const motivo = validarSenha(d.senha); if (motivo) throw new Error(motivo);
  if (d.papel !== "admin" && d.papel !== "operador") throw new Error("papel inválido");
  await q(`INSERT INTO entrada.contas (nome, hash, papel, pacotes) VALUES ($1,$2,$3,$4)`, [d.nome, await hashSenha(d.senha), d.papel, d.pacotes]);
}

export async function contaPorNome(q: Q, nome: string): Promise<(Conta & { hash: string }) | null> {
  const [r] = await q(`SELECT nome, hash, papel, pacotes, ativa FROM entrada.contas WHERE nome=$1`, [nome]);
  return r ? { ...linha(r), hash: r.hash } : null;
}

export async function listarContas(q: Q): Promise<Conta[]> {
  return (await q(`SELECT nome, papel, pacotes, ativa FROM entrada.contas ORDER BY nome`)).map(linha);
}

export async function alterarConta(q: Q, nome: string, m: { papel?: "admin" | "operador"; pacotes?: string[]; ativa?: boolean; senha?: string }): Promise<void> {
  if (m.senha !== undefined) { const motivo = validarSenha(m.senha); if (motivo) throw new Error(motivo); }
  if (m.papel !== undefined && m.papel !== "admin" && m.papel !== "operador") throw new Error("papel inválido");
  const r = await q(`UPDATE entrada.contas SET papel=COALESCE($2,papel), pacotes=COALESCE($3,pacotes), ativa=COALESCE($4,ativa), hash=COALESCE($5,hash) WHERE nome=$1 RETURNING nome`,
    [nome, m.papel ?? null, m.pacotes ?? null, m.ativa ?? null, m.senha !== undefined ? await hashSenha(m.senha) : null]);
  if (!r.length) throw new Error("conta não encontrada");
  if (m.senha !== undefined || m.ativa === false) {
    await fecharSessoesDe(q, nome);
    await q(`UPDATE entrada.terminais SET revogado_em=now() WHERE conta=$1 AND revogado_em IS NULL`, [nome]);   // os terminais também
    await q(`DELETE FROM entrada.conexoes WHERE conta=$1 AND NOT entregue`, [nome]);   // e a conexão confirmada que ainda não virou chave
  }
}

export async function abrirSessao(q: Q, conta: string, longa: boolean): Promise<string> {
  const id = randomBytes(32).toString("base64url");
  await q(`INSERT INTO entrada.sessoes (hash, conta, expira_em, longa) VALUES ($1,$2, now() + $3::interval, $4)`,
    [hashDaSessao(id), conta, longa ? "30 days" : "12 hours", longa]);
  return id;
}

/** A conta da sessão, ou null (inexistente, expirada, conta desativada). Renova o prazo da sessão curta. */
export async function sessaoValida(q: Q, id: string | undefined): Promise<Conta | null> {
  if (!id || !/^[A-Za-z0-9_-]{43}$/.test(id)) return null;
  const [r] = await q(
    `UPDATE entrada.sessoes s SET visto_em=now(), expira_em = CASE WHEN s.longa THEN s.expira_em ELSE now() + interval '12 hours' END
       FROM entrada.contas c
      WHERE s.hash=$1 AND c.nome=s.conta AND c.ativa AND s.expira_em > now()
      RETURNING c.nome, c.papel, c.pacotes, c.ativa`, [hashDaSessao(id)]);
  return r ? linha(r) : null;
}

export async function fecharSessao(q: Q, id: string): Promise<void> {
  await q(`DELETE FROM entrada.sessoes WHERE hash=$1`, [hashDaSessao(id)]);
}
export async function fecharSessoesDe(q: Q, conta: string): Promise<void> {
  await q(`DELETE FROM entrada.sessoes WHERE conta=$1`, [conta]);
}

export async function registrarEvento(q: Q, tipo: string, conta: string | null, ip: string, dados: object = {}): Promise<void> {
  try { await q(`INSERT INTO entrada.eventos (tipo, conta, ip, dados) VALUES ($1,$2,$3,$4)`, [tipo, conta, ip, dados]); } catch { /* evento perdido não derruba o login */ }
}

export async function haContas(q: Q): Promise<boolean> {
  return (await q(`SELECT 1 FROM entrada.contas LIMIT 1`)).length > 0;
}

export async function criarPrimeiroAdmin(q: Q, nome: string, senha: string): Promise<void> {
  if (await haContas(q)) throw new Error("já existe uma conta: o primeiro acesso está encerrado");
  if (!NOME.test(nome)) throw new Error("nome de conta inválido: use letras minúsculas, números, ponto, hífen ou sublinhado (2 a 40)");
  const motivo = validarSenha(senha); if (motivo) throw new Error(motivo);
  // A linha única de entrada.instalacao serializa: dois pedidos ao mesmo tempo não criam dois admins.
  try {
    await q(`WITH i AS (INSERT INTO entrada.instalacao (unica) VALUES (true) RETURNING 1)
             INSERT INTO entrada.contas (nome, hash, papel, pacotes) SELECT $1, $2, 'admin', '{}' FROM i`, [nome, await hashSenha(senha)]);
  } catch (e: any) {
    if (e?.code === "23505") throw new Error("já existe uma conta: o primeiro acesso está encerrado");
    throw e;
  }
}

/** Papel de trabalho e Ponte da conta (plano 9A), gerais e por pacote. Sem registro: nada escolhido ainda. */
export async function lerPreferencias(q: Q, conta: string): Promise<PreferenciasConta> {
  const [r] = await q(`SELECT funcao, ponte, pacotes, tema FROM entrada.preferencias WHERE conta=$1`, [conta]);
  return { funcao: r?.funcao ?? null, ponte: r?.ponte ?? null, pacotes: r?.pacotes ?? {}, tema: r?.tema ?? null };
}
/** Sem pacote: grava o geral (só o que veio). Com pacote: a mudança daquele pacote, pela regra de aplicarNoPacote. */
export async function salvarPreferencias(q: Q, conta: string, p: { funcao?: string | null; ponte?: string[] | null; limpar?: boolean; tema?: string | null }, pacote?: string): Promise<void> {
  // O tema é da conta (vale em todos os pacotes): grava na linha geral, com ou sem pacote no pedido.
  if (p.tema !== undefined) {
    await q(`INSERT INTO entrada.preferencias (conta, tema) VALUES ($1, $2)
             ON CONFLICT (conta) DO UPDATE SET tema = EXCLUDED.tema, atualizado_em = now()`, [conta, p.tema]);
    const { tema: _t, ...resto } = p;
    if (!Object.keys(resto).length) return;
    p = resto;
  }
  if (pacote) {
    const atual = await lerPreferencias(q, conta);
    await q(`INSERT INTO entrada.preferencias (conta, pacotes) VALUES ($1, $2)
             ON CONFLICT (conta) DO UPDATE SET pacotes = EXCLUDED.pacotes, atualizado_em = now()`,
      [conta, JSON.stringify(aplicarNoPacote(atual.pacotes, pacote, p))]);
    return;
  }
  await q(`INSERT INTO entrada.preferencias (conta, funcao, ponte) VALUES ($1, $2, $3)
           ON CONFLICT (conta) DO UPDATE SET funcao = CASE WHEN $4 THEN EXCLUDED.funcao ELSE entrada.preferencias.funcao END,
             ponte = CASE WHEN $5 THEN EXCLUDED.ponte ELSE entrada.preferencias.ponte END, atualizado_em = now()`,
    [conta, p.funcao ?? null, p.ponte === undefined || p.ponte === null ? null : JSON.stringify(p.ponte), p.funcao !== undefined, p.ponte !== undefined]);
}

