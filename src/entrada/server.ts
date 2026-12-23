/**
 * atlas-entrada: o único endereço do Atlas. Exige login e repassa /<id>/... ao atlas-web do pacote e
 * /<id>/core/... ao atlas-core dele, com o segredo do pacote (X-Atlas-Entrada), a conta (X-Atlas-Conta)
 * e a base do caminho (X-Atlas-Base). Os X-Atlas-* e o cookie do navegador nunca passam adiante.
 * Não executa nada: só autentica, autoriza o pacote e repassa.
 */
import { isIP } from "node:net";
import { createServer, request, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PacoteDoRegistro } from "../registro.ts";
import { Tentativas, ipDoPedido, proxiesConfiaveis, type ConfiaEm, type Conta } from "./contas.ts";
import { rotear, podeVer, caminhoHostil, soAdmin } from "./rotear.ts";
import { preferenciaEfetiva, type PreferenciasConta } from "./preferencias.ts";
import { confere } from "./segredo.ts";
import { vestirPagina, arquivoDeFonte } from "../temas/servidor.ts";
import { textosDaEntrada, traduzirPagina } from "./vocabulario.ts";
import { rotaDoTerminal } from "./terminal-rotas.ts";
import { enviarMensageiro, avisarMensageiro } from "./mensageiro.ts";
import { chamarCore, conferirEntrega, entregar, type DepsEntrega } from "./entregas.ts";
import type { Tema } from "../temas/tema.ts";
import type { Atualizacao } from "./atualizacao.ts";

export interface Armazem {
  sessaoValida(id: string | undefined): Promise<Conta | null>;
  conferirLogin(nome: string, senha: string): Promise<Conta | null>;
  /** A conta pelo nome, só se estiver ativa (para pedidos que uma pessoa já aprovou). */
  contaAtiva(nome: string): Promise<Conta | null>;
  abrirSessao(nome: string, longa: boolean): Promise<string>;
  fecharSessao(id: string): Promise<void>;
  haContas(): Promise<boolean>;
  criarPrimeiroAdmin(nome: string, senha: string): Promise<void>;
  listarContas(): Promise<Conta[]>;
  criarConta(d: { nome: string; senha: string; papel: "admin" | "operador"; pacotes: string[] }): Promise<void>;
  alterarConta(nome: string, m: { papel?: "admin" | "operador"; pacotes?: string[]; ativa?: boolean; senha?: string }): Promise<void>;
  evento(tipo: string, conta: string | null, ip: string, dados?: object): Promise<void>;
  /** Papel e Ponte de cada conta (plano 9A). */
  lerPreferencias(conta: string): Promise<PreferenciasConta>;
  /** Sem pacote: o papel e a Ponte gerais. Com pacote: os daquele pacote ("limpar" volta ao geral). */
  salvarPreferencias(conta: string, p: { funcao?: string | null; ponte?: string[] | null; limpar?: boolean; tema?: string | null }, pacote?: string): Promise<void>;
}

const PAPEIS_VALIDOS = new Set(["devops", "dev", "techlead", "arquiteto", "gerente", "outro"]);
/** Valida papel e Ponte vindos da tela ou do Imediato. Pura. */
const ID_PACOTE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const ID_TEMA = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export function validarPreferencias(b: any): { funcao?: string | null; ponte?: string[] | null; limpar?: boolean; pacote?: string; tema?: string | null } | string {
  const out: { funcao?: string | null; ponte?: string[] | null; limpar?: boolean; pacote?: string; tema?: string | null } = {};
  if (b?.pacote !== undefined && b.pacote !== null) { if (!ID_PACOTE.test(String(b.pacote))) return "pacote inválido"; out.pacote = String(b.pacote); }
  if (b?.limpar === true) { if (!out.pacote) return "limpar só vale para um pacote"; out.limpar = true; }
  if (b?.funcao !== undefined) { if (b.funcao !== null && !PAPEIS_VALIDOS.has(String(b.funcao))) return "papel desconhecido"; out.funcao = b.funcao; }
  if (b?.ponte !== undefined) {
    if (b.ponte !== null && (!Array.isArray(b.ponte) || b.ponte.length > 40 || !b.ponte.every((x: unknown) => typeof x === "string" && /^[a-z][a-z0-9-]{1,40}$/.test(x)))) return "lista de painéis inválida";
    out.ponte = b.ponte;
  }
  // O tema vale para a conta inteira (todos os pacotes); null volta ao padrão da instalação.
  if (b?.tema !== undefined) {
    if (b.tema !== null && (typeof b.tema !== "string" || b.tema.length > 40 || !ID_TEMA.test(b.tema))) return "tema inválido (o id do tema: letras minúsculas, números e hífen)";
    if (out.pacote) return "o tema vale para a conta, não para um pacote";
    out.tema = b.tema;
  }
  return out;
}

/** Terminais conectados à conta (src/entrada/terminais.ts), já ligados ao banco. */
export interface DepsTerminais {
  criarConexao(nome: unknown, ip: string): Promise<{ codigo: string; troca: string; expira_em: string }>;
  verConexao(codigo: unknown): Promise<{ nome: string; ip: string | null; criada_em: string } | null>;
  confirmarConexao(conta: string, codigo: unknown): Promise<string | null>;
  trocar(troca: unknown): Promise<{ estado: "esperando" | "pronta" | "invalida"; chave?: string; conta?: string }>;
  contaDaChave(chave: unknown): Promise<{ conta: Conta; terminal: string } | null>;
  listarTerminais(conta: string): Promise<{ id: number; nome: string; criado_em: string; usado_em: string }[]>;
  revogarTerminal(conta: string, id: number): Promise<boolean>;
  revogarChave(chave: unknown): Promise<boolean>;
}

export interface DepsEntrada {
  terminais?: DepsTerminais;
  armazem: Armazem;
  registro: () => PacoteDoRegistro[];
  segredo: (id: string) => string | null;
  origem: string;            // ATLAS_ENTRADA_ORIGEM, ex.: https://atlas.empresa.com
  /** ATLAS_ENTRADA_PROXY_CONFIAVEL: o texto da variável ("1", endereços, faixas), true para "1", ou o teste já pronto. */
  proxyConfiavel: string | boolean | ConfiaEm;
  endereco: string;          // ATLAS_ENTRADA_ENDERECO: onde escuta, um ou mais endereços (para validar a combinação com a origem)
  /** Primeiro acesso guiado (plano 7): rotas e o passo que falta. */
  onboarding?: { atender: (req: IncomingMessage, res: ServerResponse, url: URL, conta: Conta, json: any, lerJson: any) => Promise<boolean>; destino: (conta: Conta) => string | null };
  porta?: number;            // porta onde escuta (para aceitar localhost e 127.0.0.1)
  extras?: string[];         // ATLAS_ENTRADA_ORIGENS_EXTRAS: outras origens aceitas (ex.: o Caddy da rede local)
  /** O tema padrão da instalação, já validado: veste as páginas de login e de boas-vindas e dá o vocabulário delas (plano 12). */
  temaDasPaginas?: () => Tema | null;
  /** The notice of a new version (issue #53). Administrator only. */
  atualizacao?: Atualizacao;
}

const PAGINAS = join(dirname(fileURLToPath(import.meta.url)), "paginas");
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const SEGURANCA: Record<string, string> = { "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY" };
// Cabeçalhos que não atravessam um proxy (RFC 9110 7.6.1).
const SALTO = new Set(["connection", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade", "te", "trailer", "proxy-authorization", "proxy-authenticate"]);

/** A página foi aberta por um endereço fora da lista: diz o que houve e como resolver. */
const ENDERECO_DESCONHECIDO = "esta página foi aberta por um endereço que o Atlas não conhece, e por isso ele não aceita mudanças vindas dela. Abra pelo endereço configurado ou, se este também é seu, acrescente-o em ~/.config/atlas/entrada.env (ATLAS_ENTRADA_ORIGENS_EXTRAS) e rode: systemctl --user restart atlas-entrada";

const local = (e: string) => e === "127.0.0.1" || e === "::1" || e === "localhost";
const TODAS = new Set(["0.0.0.0", "::"]);

/**
 * Onde a entrada escuta (ATLAS_ENTRADA_ENDERECO): por padrão, só na própria máquina. Uma lista separada por
 * vírgula escuta em cada endereço, como 127.0.0.1,192.0.2.28: a própria máquina para o Atlas falar com a entrada
 * (o Copiloto, o comando atlas, um Caddy local) e o IP da rede para um proxy de outra máquina. 0.0.0.0 ou ::
 * (todas as interfaces) só sozinhos. Um valor que não é endereço lança o erro: a entrada não sobe. Pura.
 */
export function enderecosDaEntrada(texto: string | undefined): string[] {
  const itens = String(texto ?? "").trim() ? String(texto).split(",").map((x) => x.trim()) : ["127.0.0.1"];
  for (const e of itens) {
    if (e !== "localhost" && !isIP(e)) throw new Error(`ATLAS_ENTRADA_ENDERECO: "${e}" não é um endereço. Use 127.0.0.1, o IP da rede, ou os dois separados por vírgula (127.0.0.1,192.0.2.28).`);
  }
  const unicos = [...new Set(itens)];
  if (unicos.length > 1 && unicos.some((e) => TODAS.has(e))) throw new Error(`ATLAS_ENTRADA_ENDERECO: ${unicos.find((e) => TODAS.has(e))} já escuta em todas as interfaces e não se combina com outro endereço.`);
  return unicos;
}

/** Origens aceitas para escrita: a pública e, com a entrada só na máquina, as duas formas de loopback. Pura. */
export function origensDaEntrada(origem: string, endereco: string, porta: number, extras: string[] = []): Set<string> {
  const s = new Set([origem, ...extras]);
  if (enderecosDaEntrada(endereco).some(local)) { s.add(`http://localhost:${porta}`); s.add(`http://127.0.0.1:${porta}`); }
  return s;
}

/**
 * Origens extras (ATLAS_ENTRADA_ORIGENS_EXTRAS, separadas por vírgula), por exemplo o Caddy da rede local
 * em https. Só https ou loopback; o resto é ignorado. Pura.
 */
export function origensExtras(texto: string | undefined): string[] {
  return String(texto ?? "").split(",").map((x) => x.trim().replace(/\/+$/, ""))
    .filter((x) => /^https:\/\/[^\s/]+$/.test(x) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(x));
}

/** O cookie de sessão leva Secure? Com a origem principal em https, ou com o pedido vindo em https pelo proxy confiável. Pura. */
export function cookieSeguro(origem: string, proxyConfiavel: boolean, proto: unknown): boolean {
  return origem.startsWith("https://") || (proxyConfiavel && String(proto ?? "").split(",")[0].trim() === "https");
}

/** Caminho de volta depois do login: só caminho local ("/x"), nunca "//host" nem esquema. */
export function voltaSegura(v: unknown): string {
  const s = String(v ?? "");
  return /^\/(?![\/\\])[^\s]*$/.test(s) && !caminhoHostil(s) ? s : "/";
}

function cookieDaSessao(req: IncomingMessage): string | undefined {
  for (const parte of String(req.headers.cookie ?? "").split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === "atlas_sessao") return v.join("=");
  }
  return undefined;
}

function json(res: ServerResponse, status: number, corpo: unknown, extra: Record<string, string | string[]> = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-security-policy": CSP, ...SEGURANCA, ...extra }).end(JSON.stringify(corpo));
}

async function lerJson(req: IncomingMessage): Promise<any> {
  let t = "";
  for await (const d of req) { t += d; if (t.length > 64_000) throw new Error("corpo grande demais"); }
  try { return t ? JSON.parse(t) : {}; } catch { return {}; }
}

const TIPOS: Record<string, string> = { html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8" };
function pagina(res: ServerResponse, nome: string, tema: (() => Tema | null) | undefined = undefined) {
  const ext = nome.split(".").pop()!;
  let corpo: Buffer | string = readFileSync(join(PAGINAS, nome));
  // As páginas HTML saem com as cores e a fonte do tema da instalação (um <style>, sem script: a CSP não deixa).
  // e com as frases no vocabulário dele (sem tema: o padrão). Traduz primeiro, veste depois.
  if (ext === "html") {
    let t: Tema | null = null;
    try { t = tema?.() ?? null; } catch { t = null; }
    const texto = traduzirPagina(corpo.toString("utf8"), textosDaEntrada(t));
    try { corpo = t ? vestirPagina(texto, t) : texto; } catch { corpo = texto; /* sem tema: fica o visual de login.css */ }
  }
  res.writeHead(200, { "content-type": TIPOS[ext], "cache-control": "no-store", "content-security-policy": CSP, ...SEGURANCA }).end(corpo);
}

/** Arquivo de fonte das páginas da entrada (só os da lista de src/temas/servidor.ts). */
function fonte(res: ServerResponse, nome: string) {
  const arq = arquivoDeFonte(nome);
  let corpo: Buffer | null = null;
  try { corpo = arq ? readFileSync(arq) : null; } catch { corpo = null; }
  if (!corpo) { res.writeHead(404, { "content-type": "text/plain; charset=utf-8", ...SEGURANCA }).end("não encontrado"); return; }
  res.writeHead(200, { "content-type": "font/woff2", "cache-control": "public, max-age=86400", ...SEGURANCA }).end(corpo);
}

/** O ícone da aba: o mesmo arquivo da interface. Público, porque o navegador o pede antes do login. */
const ICONE = join(PAGINAS, "..", "..", "..", "ui", "public", "icone.svg");
function icone(res: ServerResponse) {
  res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400", ...SEGURANCA }).end(readFileSync(ICONE));
}

export function criarEntrada(d: DepsEntrada): Server {
  const soNaMaquina = enderecosDaEntrada(d.endereco).every(local);
  if (!soNaMaquina && !d.origem.startsWith("https://")) {
    throw new Error(`a entrada só escuta fora da máquina (${d.endereco}) com ATLAS_ENTRADA_ORIGEM em https; hoje ela é ${d.origem || "(vazia)"}. Ponha um proxy com TLS na frente (o Caddy do deploy) e defina a origem https.`);
  }
  // Os X-Forwarded-* só valem vindos do proxy (issue #19); um valor que não é endereço nem faixa para a partida.
  const confia: ConfiaEm | null = typeof d.proxyConfiavel === "function" ? d.proxyConfiavel
    : proxiesConfiaveis(d.proxyConfiavel === true ? "1" : d.proxyConfiavel === false ? "" : d.proxyConfiavel);
  const doProxy = (req: IncomingMessage) => !!confia?.(req.socket?.remoteAddress);
  const tentativas = new Tentativas();
  const seguro = d.origem.startsWith("https://");
  // Primeiro acesso pela tela só com a entrada fechada na máquina (sem proxy, sem https): só quem já está
  // na máquina chega à tela. Na VPS, o administrador é definido pelo terminal (./criar-admin.sh).
  const pelaTela = soNaMaquina && !confia && !seguro;
  const seguroNo = (req: IncomingMessage) => cookieSeguro(d.origem, doProxy(req), req.headers["x-forwarded-proto"]);
  const cookie = (id: string, longa: boolean, req: IncomingMessage) => `atlas_sessao=${id}; Path=/; HttpOnly; SameSite=Strict${seguroNo(req) ? "; Secure" : ""}${longa ? "; Max-Age=2592000" : ""}`;
  const origens = origensDaEntrada(d.origem, d.endereco, d.porta ?? 0, d.extras ?? []);
  const escritaOk = (req: IncomingMessage) => ["GET", "HEAD"].includes(req.method ?? "GET") || origens.has(String(req.headers.origin ?? ""));

  // O terminal: pedir conexão e bater o código têm limite próprio (um código tem 6 caracteres; a chave, 256 bits).
  const conexoesPorIp = new Tentativas(), codigosErrados = new Tentativas();

  /** /entrada/terminal/*: o programa atlas. Nunca olha o cookie; o que vale é a chave. */
  async function terminal(req: IncomingMessage, res: ServerResponse, url: URL, ip: string): Promise<void> {
    const t = d.terminais, r = url.pathname, m = req.method ?? "GET";
    if (!t) return json(res, 404, { erro: "este Atlas não conecta terminais" });
    if (m === "POST" && r === "/entrada/terminal/conexoes") {
      if (conexoesPorIp.bloqueado(`ip:${ip}`)) return json(res, 429, { erro: "muitos pedidos de conexão; espere 15 minutos" });
      conexoesPorIp.registrarErro(`ip:${ip}`);
      const c = await t.criarConexao((await lerJson(req)).nome, ip);
      await d.armazem.evento("terminal-pedido", null, ip, {});
      return json(res, 200, { ...c, endereco: `${d.origem}/entrada/conectar` });
    }
    if (m === "POST" && r === "/entrada/terminal/conexoes/troca") {
      const x = await t.trocar((await lerJson(req)).troca);
      if (x.estado === "esperando") return json(res, 202, { esperando: true });
      if (x.estado !== "pronta") return json(res, 410, { erro: "este pedido de conexão venceu ou já foi usado; rode atlas conectar de novo" });
      await d.armazem.evento("terminal-conectado", x.conta ?? null, ip, {});
      return json(res, 200, { chave: x.chave, conta: x.conta });
    }
    const auth = String(req.headers.authorization ?? "");
    const quem = auth.startsWith("Bearer ") ? await t.contaDaChave(auth.slice(7)) : null;
    if (!quem) return json(res, 401, { erro: "chave do terminal ausente, revogada ou vencida; rode atlas conectar" });
    if (m === "POST" && r === "/entrada/terminal/desconectar") {
      await t.revogarChave(auth.slice(7));
      await d.armazem.evento("terminal-desconectado", quem.conta.nome, ip, { nome: quem.terminal });
      return json(res, 200, { ok: true });
    }
    const rota = rotaDoTerminal(m, r);
    if (!rota) return json(res, 404, { erro: "não encontrado" });
    if (rota.tipo === "eu") return json(res, 200, { conta: quem.conta.nome, terminal: quem.terminal });
    if (rota.tipo === "pacotes") return json(res, 200, { pacotes: d.registro().filter((p) => podeVer(quem.conta, p.id)).map((p) => ({ id: p.id, nome: p.nome })) });
    const p = d.registro().find((x) => x.id === rota.pacote);
    if (!p || !podeVer(quem.conta, p.id)) return json(res, 404, { erro: "esse pacote não existe ou a sua conta não tem acesso a ele" });
    if (!p.atras_da_entrada) return json(res, 409, { erro: "este pacote ainda não atende pela entrada do Atlas" });
    const corpo = m === "POST" ? await lerJson(req) : undefined;
    const x = await entregas.core(p, m, rota.caminho + url.search, corpo, quem.conta.nome, { "x-atlas-terminal": encodeURIComponent(quem.terminal) });
    if (x.status === 0) return json(res, 502, { erro: "o pacote não respondeu; veja se o atlas-core dele está no ar" });
    return json(res, x.status, x.corpo);
  }

  const entregas: DepsEntrega = { registro: d.registro, origem: d.origem, conta: (n) => d.armazem.contaAtiva(n), core: chamarCore(d.segredo) };

  async function entradaPropria(req: IncomingMessage, res: ServerResponse, url: URL, conta: Conta | null, ip: string): Promise<void> {
    const r = url.pathname, m = req.method;
    if (m === "GET" && (r === "/entrada/login" || r === "/entrada/login.html")) return pagina(res, "login.html", d.temaDasPaginas);
    if (m === "GET" && r === "/entrada/icone.svg") return icone(res);
    if (m === "GET" && r.startsWith("/entrada/fonte/")) return fonte(res, r.slice(15));
    if (m === "GET" && (r === "/entrada/login.css" || r === "/entrada/login.js" || r === "/entrada/boas-vindas.js" || r === "/entrada/conectar.js")) return pagina(res, r.slice(9));
    if (m === "GET" && r === "/entrada/boas-vindas") { if (!conta) { res.writeHead(302, { location: "/entrada/login?volta=%2Fentrada%2Fboas-vindas", ...SEGURANCA }).end(); return; } return pagina(res, "boas-vindas.html", d.temaDasPaginas); }
    // O Imediato monta a Ponte de quem confirmou: só com o segredo do pacote Atlas (chamada interna, sem sessão).
    if (m === "POST" && r === "/entrada/interno/preferencias") {
      const h = req.headers["x-atlas-entrada"];
      if (!h) return json(res, 401, { erro: "só para o Atlas" });
      if (!confere(h as string, d.segredo("atlas"))) return json(res, 403, { erro: "segredo errado" });
      const b = await lerJson(req);
      if (!/^[a-z][a-z0-9._-]{1,39}$/.test(String(b.conta ?? ""))) return json(res, 400, { erro: "conta inválida" });
      const v = validarPreferencias(b); if (typeof v === "string") return json(res, 400, { erro: v });
      const { pacote: pacI, ...mudancaI } = v;
      if (pacI && !d.registro().some((p) => p.id === pacI)) return json(res, 400, { erro: "pacote desconhecido" });
      await d.armazem.salvarPreferencias(String(b.conta), mudancaI, pacI);
      return json(res, 200, { ok: true });
    }
    // O Imediato lê o papel de quem conversa com ele (atlas_minha_ponte): só com o segredo do pacote Atlas.
    if (m === "GET" && r === "/entrada/interno/eu") {
      const h = req.headers["x-atlas-entrada"];
      if (!h) return json(res, 401, { erro: "só para o Atlas" });
      if (!confere(h as string, d.segredo("atlas"))) return json(res, 403, { erro: "segredo errado" });
      const nome = String(url.searchParams.get("conta") ?? ""), pac = url.searchParams.get("pacote");
      if (!/^[a-z][a-z0-9._-]{1,39}$/.test(nome) || (pac && !ID_PACOTE.test(pac))) return json(res, 400, { erro: "conta ou pacote inválido" });
      const pr = await d.armazem.lerPreferencias(nome).catch(() => ({ funcao: null, ponte: null, pacotes: {} }));
      return json(res, 200, preferenciaEfetiva(pr, pac));
    }
    // Pedido de missão a outro pacote (atlas_abrir_missao): antes do cartão, conferir; aprovado, entregar.
    // Mensageiro (issue #15): a package core asks, with its own secret, to deliver its request or its decision.
    const mg = /^\/entrada\/interno\/mensageiro\/(enviar|avisar)$/.exec(r);
    if (m === "POST" && mg) {
      const quem = String(req.headers["x-atlas-pacote"] ?? ""), h = req.headers["x-atlas-entrada"];
      if (!h || !quem) return json(res, 401, { erro: "só para os pacotes do Atlas" });
      if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(quem) || !confere(h as string, d.segredo(quem))) return json(res, 403, { erro: "segredo errado" });
      const chave = String((await lerJson(req))?.chave ?? "");
      const dm = { registro: d.registro, core: entregas.core };
      const e = mg[1] === "enviar" ? await enviarMensageiro(dm, quem, chave) : await avisarMensageiro(dm, quem, chave);
      return json(res, e.status, e.corpo);
    }
    if (m === "POST" && (r === "/entrada/interno/entregas" || r === "/entrada/interno/entregas/conferir")) {
      const h = req.headers["x-atlas-entrada"];
      if (!h) return json(res, 401, { erro: "só para o Atlas" });
      if (!confere(h as string, d.segredo("atlas"))) return json(res, 403, { erro: "segredo errado" });
      const b = await lerJson(req);
      const e = r.endsWith("/conferir") ? await conferirEntrega(entregas, b) : await entregar(entregas, "atlas", b?.aprovacao);
      return json(res, e.status, e.corpo);
    }
    if (m === "GET" && r === "/entrada/conectar") {
      if (!conta) { res.writeHead(302, { location: "/entrada/login?volta=%2Fentrada%2Fconectar", ...SEGURANCA }).end(); return; }
      return pagina(res, "conectar.html", d.temaDasPaginas);
    }
    if (m === "GET" && r === "/entrada/estado") return json(res, 200, { primeiro_acesso: !(await d.armazem.haContas()), pela_tela: pelaTela, conectado: !!conta });
    if (m !== "GET" && !escritaOk(req)) return json(res, 403, { erro: ENDERECO_DESCONHECIDO });

    if (m === "POST" && r === "/entrada/login") {
      const b = await lerJson(req);
      const nome = String(b.nome ?? "").trim().toLowerCase();
      if (tentativas.bloqueado(`ip:${ip}`) || tentativas.bloqueado(`conta:${nome}`)) {
        await d.armazem.evento("login-bloqueado", nome || null, ip);
        return json(res, 429, { erro: "muitas tentativas erradas; espere 15 minutos e tente de novo" });
      }
      const c = await d.armazem.conferirLogin(nome, String(b.senha ?? ""));
      if (!c) {
        tentativas.registrarErro(`ip:${ip}`); tentativas.registrarErro(`conta:${nome}`);
        await d.armazem.evento("login-falhou", nome || null, ip);
        return json(res, 401, { erro: "conta ou senha incorreta" });
      }
      const id = await d.armazem.abrirSessao(c.nome, b.manter === true);
      await d.armazem.evento("login", c.nome, ip);
      return json(res, 200, { ok: true, volta: voltaSegura(b.volta) }, { "set-cookie": cookie(id, b.manter === true, req) });
    }
    if (m === "POST" && r === "/entrada/primeiro-admin") {
      if (await d.armazem.haContas()) return json(res, 404, { erro: "não encontrado" });
      if (!pelaTela || !local(String(req.socket.remoteAddress ?? "").replace(/^::ffff:/, ""))) {
        return json(res, 403, { erro: "nesta instalação o administrador é definido no servidor: na pasta do Atlas, rode ./criar-admin.sh" });
      }
      const b = await lerJson(req);
      try { await d.armazem.criarPrimeiroAdmin(String(b.nome ?? "").trim().toLowerCase(), String(b.senha ?? "")); }
      catch (e: any) { return json(res, 400, { erro: e.message }); }
      await d.armazem.evento("primeiro-admin", String(b.nome), ip);
      return json(res, 200, { ok: true });
    }
    if (!conta) return json(res, 401, { erro: "faça login" });
    if (m === "POST" && r === "/entrada/sair") {
      const id = cookieDaSessao(req); if (id) await d.armazem.fecharSessao(id);
      await d.armazem.evento("sair", conta.nome, ip);
      return json(res, 200, { ok: true }, { "set-cookie": `atlas_sessao=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${seguroNo(req) ? "; Secure" : ""}` });
    }
    if (m === "GET" && r === "/entrada/eu") {
      const pac = url.searchParams.get("pacote");
      if (pac && (!ID_PACOTE.test(pac) || !podeVer(conta, pac))) return json(res, 403, { erro: "este pacote não é da sua conta" });
      const pr = await d.armazem.lerPreferencias(conta.nome).catch(() => ({ funcao: null, ponte: null, pacotes: {} }));
      return json(res, 200, { nome: conta.nome, papel: conta.papel, ...preferenciaEfetiva(pr, pac), tema: pr.tema ?? null });
    }
    if (m === "GET" && r === "/entrada/conectar/ver" && d.terminais) {
      if (codigosErrados.bloqueado(`conta:${conta.nome}`)) return json(res, 429, { erro: "muitos códigos errados; espere 15 minutos" });
      const v = await d.terminais.verConexao(url.searchParams.get("codigo"));
      if (!v) { codigosErrados.registrarErro(`conta:${conta.nome}`); return json(res, 400, { erro: "código errado, vencido ou já usado; peça outro com atlas conectar" }); }
      return json(res, 200, { ...v, conta: conta.nome, ip_deste_navegador: ip });
    }
    if (m === "POST" && r === "/entrada/conectar" && d.terminais) {
      if (codigosErrados.bloqueado(`conta:${conta.nome}`)) return json(res, 429, { erro: "muitos códigos errados; espere 15 minutos" });
      const nome = await d.terminais.confirmarConexao(conta.nome, (await lerJson(req)).codigo);
      if (!nome) { codigosErrados.registrarErro(`conta:${conta.nome}`); return json(res, 400, { erro: "código errado, vencido ou já usado; peça outro com atlas conectar" }); }
      await d.armazem.evento("terminal-confirmado", conta.nome, ip, { nome });
      return json(res, 200, { nome });
    }
    if (m === "GET" && r === "/entrada/terminais" && d.terminais) return json(res, 200, { terminais: await d.terminais.listarTerminais(conta.nome) });
    const rv = /^\/entrada\/terminais\/(\d{1,15})\/revogar$/.exec(r);
    if (m === "POST" && rv && d.terminais) {
      if (!(await d.terminais.revogarTerminal(conta.nome, Number(rv[1])))) return json(res, 404, { erro: "esse terminal não é da sua conta ou já foi desconectado" });
      await d.armazem.evento("terminal-revogado", conta.nome, ip, { id: Number(rv[1]) });
      return json(res, 200, { ok: true });
    }
    if (m === "POST" && r === "/entrada/preferencias") {
      const v = validarPreferencias(await lerJson(req)); if (typeof v === "string") return json(res, 400, { erro: v });
      const { pacote, ...mudanca } = v;
      if (pacote && !podeVer(conta, pacote)) return json(res, 403, { erro: "este pacote não é da sua conta" });
      await d.armazem.salvarPreferencias(conta.nome, mudanca, pacote);
      return json(res, 200, { ok: true });
    }
    if (d.onboarding && await d.onboarding.atender(req, res, url, conta, json, lerJson)) return;
    if (m === "GET" && r === "/entrada/pacotes") {
      return json(res, 200, { pacotes: d.registro().filter((p) => podeVer(conta, p.id)).map((p) => ({ id: p.id, nome: p.nome })) });
    }
    // New version of Atlas. Only a signed-in administrator gets here (a terminal key does not); updating is done by another service.
    if (d.atualizacao && (r === "/entrada/atualizacao" || r.startsWith("/entrada/atualizacao/"))) {
      if (conta.papel !== "admin") return json(res, 403, { erro: "só o administrador cuida da versão do Atlas" });
      const a = d.atualizacao;
      if (m === "GET" && r === "/entrada/atualizacao") return json(res, 200, await a.ver(conta.nome));
      if (m === "GET" && r === "/entrada/atualizacao/andamento") return json(res, 200, { andamento: await a.andamento() });
      if (m !== "POST") return json(res, 404, { erro: "não encontrado" });
      const b = await lerJson(req);
      try {
        if (r === "/entrada/atualizacao/procurar") await a.procurar();
        else if (r === "/entrada/atualizacao/depois") await a.adiar(conta.nome, String(b?.versao ?? ""));
        else if (r === "/entrada/atualizacao/instalar") {
          await a.instalar(conta.nome, String(b?.versao ?? ""), b?.quando);
          await d.armazem.evento("atualizacao-pedida", conta.nome, ip, { versao: b.versao, quando: b.quando });
        } else if (r === "/entrada/atualizacao/cancelar") {
          await a.cancelar();
          await d.armazem.evento("atualizacao-cancelada", conta.nome, ip);
        } else if (r === "/entrada/atualizacao/config") {
          const mudanca = { ...(b?.ligada !== undefined ? { ligada: b.ligada } : {}), ...(b?.canal !== undefined ? { canal: b.canal } : {}) };
          await a.configurar(mudanca);
          await d.armazem.evento("atualizacao-config", conta.nome, ip, mudanca);
        } else return json(res, 404, { erro: "não encontrado" });
      } catch (e: any) { return json(res, 400, { erro: e.message }); }
      return json(res, 200, await a.ver(conta.nome));
    }
    if (r === "/entrada/contas" || r.startsWith("/entrada/contas/")) {
      if (conta.papel !== "admin") return json(res, 403, { erro: "só o administrador gerencia contas" });
      try {
        if (m === "GET" && r === "/entrada/contas") return json(res, 200, { contas: await d.armazem.listarContas() });
        const ids = new Set(d.registro().map((p) => p.id));
        const pacotesOk = (l: unknown) => Array.isArray(l) && l.every((x) => ids.has(String(x))) ? (l as string[]).map(String) : null;
        if (m === "POST" && r === "/entrada/contas") {
          const b = await lerJson(req);
          const pacotes = pacotesOk(b.pacotes ?? []); if (!pacotes) return json(res, 400, { erro: "pacote desconhecido na lista" });
          await d.armazem.criarConta({ nome: String(b.nome ?? "").trim().toLowerCase(), senha: String(b.senha ?? ""), papel: b.papel, pacotes });
          await d.armazem.evento("conta-criada", conta.nome, ip, { conta: b.nome, papel: b.papel, pacotes });
          return json(res, 200, { ok: true });
        }
        const mm = /^\/entrada\/contas\/([a-z][a-z0-9._-]{1,39})$/.exec(r);
        if (m === "POST" && mm) {
          const b = await lerJson(req);
          const alt: any = {};
          if (b.papel !== undefined) alt.papel = b.papel;
          if (b.ativa !== undefined) alt.ativa = b.ativa === true;
          if (b.senha !== undefined) alt.senha = String(b.senha);
          if (b.pacotes !== undefined) { const p = pacotesOk(b.pacotes); if (!p) return json(res, 400, { erro: "pacote desconhecido na lista" }); alt.pacotes = p; }
          if (mm[1] === conta.nome && (alt.ativa === false || alt.papel === "operador")) return json(res, 400, { erro: "você não pode desativar nem rebaixar a sua própria conta" });
          await d.armazem.alterarConta(mm[1], alt);
          await d.armazem.evento("conta-alterada", conta.nome, ip, { conta: mm[1], ...alt, ...(alt.senha ? { senha: "(trocada)" } : {}) });
          return json(res, 200, { ok: true });
        }
      } catch (e: any) { return json(res, 400, { erro: e.message }); }
    }
    return json(res, 404, { erro: "não encontrado" });
  }

  function repassar(req: IncomingMessage, res: ServerResponse, porta: number, caminho: string, pacote: PacoteDoRegistro, conta: Conta) {
    const id = pacote.id;
    const h: Record<string, any> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (SALTO.has(k) || k === "cookie" || k === "authorization" || k === "host" || k.startsWith("x-atlas-") || k === "x-forwarded-for") continue;
      h[k] = v;
    }
    const segredo = d.segredo(id);
    if (!segredo) return json(res, 503, { erro: "este pacote ainda não foi colocado atrás da entrada; use o endereço antigo dele, ou marque atras_da_entrada no registro e reinicie a entrada e o pacote" });
    Object.assign(h, { host: `127.0.0.1:${porta}`, "x-atlas-entrada": segredo, "x-atlas-conta": conta.nome, "x-atlas-base": `/${id}` });
    // Quem confere o endereço público é a entrada. Conferido, o pedido segue com a origem do próprio pacote, que ele
    // sempre aceita: mudar o endereço da entrada não exige reiniciar os pacotes. Origem estranha segue como veio.
    if (origens.has(String(h.origin ?? ""))) h.origin = `http://127.0.0.1:${pacote.porta_web}`;
    const interno = request({ host: "127.0.0.1", port: porta, method: req.method, path: caminho, headers: h }, (r) => {
      const volta: Record<string, any> = {};
      for (const [k, v] of Object.entries(r.headers)) if (!SALTO.has(k) && k !== "set-cookie") volta[k] = v;
      if (!volta["content-security-policy"]) volta["content-security-policy"] = CSP;
      res.writeHead(r.statusCode ?? 502, { ...volta, ...SEGURANCA });
      res.flushHeaders();
      r.pipe(res);
      // O pacote caiu no meio (core reiniciando): o pipe não termina a resposta, e a conexão do navegador ficaria
      // aberta e muda. Fecha também, para o navegador reconectar (a transmissão ao vivo depende disso).
      const cortar = () => { if (!res.writableEnded) res.destroy(); };
      r.on("aborted", cortar);
      r.on("error", cortar);
      r.on("close", () => { if (!r.complete) cortar(); });
    });
    interno.on("error", () => { if (!res.headersSent) json(res, 502, { erro: "o pacote não respondeu; veja se o atlas-web e o atlas-core dele estão no ar" }); else res.destroy(); });
    res.on("close", () => interno.destroy());
    req.pipe(interno);
  }

  return createServer(async (req, res) => {
    try {
      const bruto = req.url ?? "/";
      const url = new URL(bruto, "http://entrada");
      if (req.method === "GET" && url.pathname === "/favicon.ico") return icone(res);
      const ip = ipDoPedido(req, confia);
      if (url.pathname.startsWith("/entrada/terminal/")) return await terminal(req, res, url, ip);
      const conta = await d.armazem.sessaoValida(cookieDaSessao(req));
      if (url.pathname.startsWith("/entrada/") || url.pathname === "/entrada") return await entradaPropria(req, res, url, conta, ip);
      const querPagina = req.method === "GET" && String(req.headers.accept ?? "").includes("text/html");
      if (!conta) {
        if (querPagina) { res.writeHead(302, { location: `/entrada/login?volta=${encodeURIComponent(voltaSegura(bruto))}`, ...SEGURANCA }).end(); return; }
        return json(res, 401, { erro: "faça login" });
      }
      if (url.pathname === "/") {
        const falta = d.onboarding?.destino(conta);
        if (falta) { res.writeHead(302, { location: falta, ...SEGURANCA }).end(); return; }
        const meus = d.registro().filter((p) => podeVer(conta, p.id));
        const primeiro = meus.find((p) => p.id === "atlas" && p.atras_da_entrada) ?? meus.find((p) => p.atras_da_entrada) ?? meus[0];
        res.writeHead(302, { location: primeiro ? `/${primeiro.id}/` : "/entrada/login?vazio=1", ...SEGURANCA }).end(); return;
      }
      const dest = rotear(bruto, conta, d.registro());
      if (!dest || dest.tipo === "entrada") return json(res, 404, { erro: "não encontrado" });
      if (dest.tipo === "redirecionar") { res.writeHead(302, { location: dest.caminho, ...SEGURANCA }).end(); return; }
      if (!escritaOk(req)) return json(res, 403, { erro: ENDERECO_DESCONHECIDO });
      if (dest.tipo === "core" && soAdmin(req.method ?? "GET", dest.caminho) && conta.papel !== "admin") {
        return json(res, 403, { erro: "só o administrador muda a configuração e registra pacotes" });
      }
      const porta = dest.tipo === "core" ? dest.pacote.porta_core : dest.pacote.porta_web;
      repassar(req, res, porta, dest.caminho, dest.pacote, conta);
    } catch (e: any) {
      if (!res.headersSent) json(res, 500, { erro: `erro na entrada: ${e?.message ?? e}` }); else res.destroy();
    }
  });
}
