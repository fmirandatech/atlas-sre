/**
 * Portão de aprovação do Atlas (v2). Vale para QUALQUER motor de agente: as ações
 * só existem como ferramentas do atlas-mcp, e toda ferramenta de ação passa aqui.
 *
 * Decisão em duas partes:
 *  - `decidirPortao` (pura, testada): liberar, pedir ao operador ou negar sempre.
 *    Usa o classificador do pacote (ou o padrão, conservador) e a classe do host
 *    no inventário.
 *  - `aguardarDecisao` (banco): grava o pedido em atlas.aprovacoes e espera o
 *    operador decidir na ponte, com prazo.
 *
 * Autorização nominal do host: o primeiro comando
 * num host, em cada missão, sempre pede aprovação; depois de aprovado, leituras no
 * mesmo host e missão passam sozinhas. Ação que muda algo pede sempre.
 */
import type { Classificacao } from "./pacote.ts";

/**
 * Classificador padrão do núcleo (sem pacote): conservador. Recebe o comando na
 * forma `ssh <host> "<comando>"`. Só reconhece leitura simples e sem encadeamento;
 * o resto é tratado como mudança (pede aprovação). O pacote pode trocar por um
 * classificador do ambiente (o pacote pode trazer o seu).
 */
const LEITURA = /^(df|du|free|uptime|uname|hostname|date|id|whoami|cat|head|tail|ls|stat|wc|lsblk|findmnt|ps|top -b|journalctl|ss|ip (a|addr|route|link)|systemctl (status|show|is-active|is-enabled|list-units|list-timers)|docker (ps|images|info|inspect|system df|service (ls|ps|inspect)|node (ls|inspect)|stack (ls|ps))|crictl (ps|images|pods|stats)|kubectl (get|describe|top|logs))(?=\s|$)/;
/**
 * Reads that some option turns into something else: change the host, write a file or reach another host. For these the
 * whole command has to match, with only the options listed here; anything else asks. Long options are complete on
 * purpose, because these programs also accept them abbreviated.
 */
const TEXTO = String.raw`(?:'(?!-)[^']*'|"(?!-)[^"]*"|[^\s'"-][^\s'"]*)`;
const inteiro = (cmd: string, opcoes: string) => new RegExp(`^${cmd}(?:\\s+(?:${opcoes}))*$`);
const SO_ASSIM: [RegExp, RegExp][] = [
  [/^ip\s/, /^ip (a|addr|route|link)(\s+(show|list|ls)(\s.*)?|\s+get\s.*)?$/],
  [/^date\b/, inteiro("date", String.raw`-u|-R|-I\w*|--utc|\+\S+|'\+[^']*'|"\+[^"]*"`)],
  [/^hostname\b/, inteiro("hostname", "-[AIdfis]+")],
  [/^journalctl\b/, inteiro("journalctl", String.raw`-[abefklmqrx]*(?:[bnoptuFSU]\S*)?|--(?:since|until|unit|user-unit|identifier|priority|lines|output|boot|grep|field)(?:=\S*(?:'[^']*'|"[^"]*")?)?|--(?:no-pager|no-hostname|all|catalog|dmesg|disk-usage|follow|full|list-boots|merge|quiet|reverse|system|user|utc)|${TEXTO}`)],
  [/^ss\b/, inteiro("ss", String.raw`-[HOVZabdeilmnoprstuwx460]+|${TEXTO}`)],
  [/^systemctl\b/, inteiro("systemctl", String.raw`-[al]+|-[npt]\s*\S+|--(?:all|failed|full|no-legend|no-pager|plain|quiet|user|value)|--(?:lines|output|property|state|type)(?:=\S+)?|${TEXTO}`)],
];
/** What the shell would rewrite ($x, \x, {a,b}) can hide an option, so it does not fit any form either. */
const leituraSimples = (c: string) => LEITURA.test(c) && SO_ASSIM.every(([quando, forma]) => !quando.test(c) || (!/[$\\{]/.test(c) && forma.test(c)));
/** A line break separates commands in the shell, like ";". One at the end changes nothing. */
const variasLinhas = (c: string) => /[\n\r]/.test(c.trim());
const PERIGOSO = /[;&|`<>]|\$\(|\b(rm|mv|dd|mkfs|kill|pkill|reboot|shutdown|poweroff|prune|delete|purge|scale|update|restart|stop|start|apply|patch|tee|chmod|chown|truncate|sed\s+-i)\b/;
const PROIBIDO = /\brm\s+-[a-z]*r[a-z]*f?\s+\/(\s|$)|\bmkfs\b|\bdd\b[^"]*\bof=\/dev\//;

export function classificadorPadrao(cmd: string): Classificacao {
  const m = cmd.match(/^ssh\s+(\S+)\s+(.*)$/s);
  let interno = (m?.[2] ?? cmd).trim();
  try { if (interno.startsWith('"')) interno = JSON.parse(interno); } catch { /* fica como veio */ }
  interno = interno.trim();
  if (!interno) return { decision: "deny", reason: "comando vazio", category: "empty" };
  if (PROIBIDO.test(interno)) return { decision: "deny", reason: "comando destrutivo", category: "hard-deny" };
  if (!PERIGOSO.test(interno) && !variasLinhas(interno) && leituraSimples(interno)) return { decision: "allow", reason: "leitura simples", category: "ssh-readonly", host: m?.[1] };
  return { decision: "deny", reason: "não reconhecido como leitura", category: "ssh-mutating", host: m?.[1] };
}

let classificador: (cmd: string) => Classificacao = classificadorPadrao;

/** O atlas-mcp instala aqui o classificador do pacote, se houver. */
export function definirClassificador(f: ((cmd: string) => Classificacao) | null) {
  classificador = f ?? classificadorPadrao;
}

function classificar(cmd: string): Classificacao {
  return classificador(cmd);
}

export type DecisaoPortao = { decisao: "liberar" | "pedir" | "negar"; motivo: string; categoria: string };

export interface PedidoComando {
  host: string;                 // hostname do inventário
  comando: string;              // o que roda no host
  classeHost: string;           // prod | nao-prod | protegido | desconhecido
  hostsAprovados: string[];     // hosts já autorizados nesta missão
}

const NEGAR_SEMPRE = new Set(["hard-deny", "jira-comment-blocked", "empty"]);

export function decidirPortao(p: PedidoComando): DecisaoPortao {
  if (!/^[A-Z0-9][A-Z0-9-]{2,30}$/.test(p.host)) {
    return { decisao: "negar", motivo: "host com nome inválido", categoria: "host-invalido" };
  }
  // O classificador avalia o comando como seria executado: ssh <host> "<comando>".
  let c = classificar(`ssh ${p.host} ${JSON.stringify(p.comando)}`);
  // Whatever classifier is in use, more than one line is more than one command.
  if (c.category === "ssh-readonly" && variasLinhas(p.comando)) c = { decision: "deny", reason: "mais de uma linha", category: "ssh-mutating", host: p.host };
  if (NEGAR_SEMPRE.has(c.category)) return { decisao: "negar", motivo: c.reason, categoria: c.category };

  const muda = c.category !== "ssh-readonly";
  if (muda && p.classeHost === "protegido") {
    return { decisao: "negar", motivo: "host protegido: nada que mude o ambiente, nem com aprovação", categoria: "protegido" };
  }
  if (muda) {
    return { decisao: "pedir", motivo: `comando que muda o ambiente (${c.reason})`, categoria: c.category };
  }
  if (!p.hostsAprovados.includes(p.host)) {
    return { decisao: "pedir", motivo: `primeiro acesso ao ${p.host} nesta missão (autorização nominal do host)`, categoria: "ssh-autorizar-host" };
  }
  return { decisao: "liberar", motivo: "leitura num host já autorizado nesta missão", categoria: "ssh-readonly" };
}

/** A autonomia da missão permite mudar o ambiente? "leitura" (só ler e propor) não. Pura, testada. */
export function autonomiaPermiteEscrita(autonomia: string | null | undefined): boolean {
  return !!autonomia && autonomia !== "leitura";
}

// ---- espera da decisão (banco) ------------------------------------------------

export const PRAZO_APROVACAO_MS = 30 * 60 * 1000;

export async function aguardarDecisao(
  q: <T = any>(sql: string, p?: any[]) => Promise<T[]>,
  pedido: { missaoId: number | null; ferramenta: string; resumo: string; comando?: string; host?: string; classe?: string; categoria?: string; pedido?: object },
  aoPedir?: (id: number) => void,
  prazoMs = PRAZO_APROVACAO_MS,
): Promise<{ aprovada: boolean; observacao: string | null; id: number }> {
  const [{ id }] = await q<any>(
    `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, comando, host, classe, categoria, pedido)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [pedido.missaoId, pedido.ferramenta, pedido.resumo, pedido.comando ?? null, pedido.host ?? null, pedido.classe ?? null, pedido.categoria ?? null, pedido.pedido ? JSON.stringify(pedido.pedido) : null]);
  aoPedir?.(id);
  const fim = Date.now() + prazoMs;
  while (Date.now() < fim) {
    const [a] = await q<any>(`SELECT estado, observacao FROM atlas.aprovacoes WHERE id=$1`, [id]);
    if (a?.estado === "aprovada") return { aprovada: true, observacao: a.observacao, id };
    if (a?.estado === "negada") return { aprovada: false, observacao: a.observacao, id };
    await new Promise((r) => setTimeout(r, 1500));
  }
  await q(`UPDATE atlas.aprovacoes SET estado='expirada', decidida_em=now() WHERE id=$1 AND estado='pendente'`, [id]);
  return { aprovada: false, observacao: "sem resposta em 30 min", id };
}
