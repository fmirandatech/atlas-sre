/**
 * Formato das notas do Obsidian para o que o Atlas faz (17/11/2026). Funções puras, testadas.
 *
 * Mesmo formato que os hooks do Claude Code e a skill /sessao-registro já usam:
 *  - sessão  (<sessoes>/<data> <título>.md): frontmatter session_id, plataforma, titulo,
 *            diretorio, inicio, fim, retomar, chamados, tags; "# título", a linha do retomar,
 *            "## Resumo", "## Chamados" e "## Registro";
 *  - chamado (<chamados>/<KEY>.md): "## Histórico" com entradas "### data · [[nota]]",
 *            só anexadas, nunca reescritas.
 * Aqui a plataforma é "atlas": quem escreve é o atlas-core, no fim da missão ou depois de um clique do operador.
 * Porte do pacote legado (17/12/2026): o operador, o nome do sistema de chamados e o fuso vêm do pacote
 * (configurarFormato); para o pacote de origem o texto sai idêntico ao do legado.
 */

export interface OpcoesFormato { operador: string; sistema: string; fuso: string }
let O: OpcoesFormato = { operador: "operador", sistema: "sistema de chamados", fuso: "America/Sao_Paulo" };
export function configurarFormato(o: Partial<OpcoesFormato>): void { O = { ...O, ...Object.fromEntries(Object.entries(o).filter(([, v]) => v)) }; }

export interface MissaoFim {
  id: number; titulo: string; pedido: string; agente: string; motor?: string; modelo?: string | null; autonomia?: string;
  estado: string; resultado: string | null; erro: string | null; sessao: string | null; comando_retomar?: string | null;
  custo_usd: number | string | null; turnos: number | null; contexto_tipo: string | null; contexto_ref: string | null;
  origem?: string | null; criada_em: string | Date; iniciada_em?: string | Date | null; terminada_em: string | Date | null;
  anexos?: Array<{ nome: string; resumo?: string | null }>;
  entrega?: { tipo: string; resumo: string; itens?: Array<{ texto: string; url: string | null }> } | null;
}

const CHAVE = /\b[A-Z][A-Z0-9]{1,15}-\d{1,7}\b/g;

/** "2026-11-17" e "2026-11-17 14:32" no fuso do banco. */
export function dataLocal(d: string | Date, comHora = false): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: O.fuso, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}${comHora ? ` ${p.hour}:${p.minute}` : ""}`;
}

/** O vault não guarda segredo: mascara o que tem cara de credencial. */
export function semSegredos(t: string): string {
  return String(t ?? "")
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[chave privada omitida]")
    .replace(/\b(glpat|ghp|gho|github_pat|xox[abp])[-_][A-Za-z0-9_-]{10,}/g, "[token omitido]")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "[chave AWS omitida]")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/g, "$1 [omitido]")
    .replace(/\b(password|passwd|senha|secret|token|api[_-]?key)(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1$2[omitido]");
}

/** Nome de arquivo válido no Obsidian (sem / \ : * ? " < > | # ^ [ ]). */
export const nomeDeArquivo = (t: string) => {
  let x = [...t.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim()].slice(0, 110);
  while (x.length && Buffer.byteLength(x.join("")) > 230) x = x.slice(0, -1);   // limite de nome de arquivo (255 bytes) com data e .md
  return x.join("");   // sem trim depois do corte: igual ao legado
};

export const chavesDoTexto = (...t: Array<string | null | undefined>) =>
  [...new Set(t.filter(Boolean).join(" ").match(CHAVE) ?? [])];

/** Chamados da missão: o contexto, se for chamado; senão, chaves citadas no título. */
export function chamadosDaMissao(m: MissaoFim): string[] {
  if (m.contexto_tipo === "chamado" && m.contexto_ref) return [m.contexto_ref];
  return chavesDoTexto(m.titulo).slice(0, 5);
}

const ehFollowup = (m: MissaoFim) => m.origem === "followup" || (m.contexto_tipo === "chamado" && /^##\s+Pr[oó]ximo passo/mi.test(m.resultado ?? ""));
const primeiras = (t: string, n: number) => t.split("\n").map((l) => l.trim()).filter((l) => l && !/^```/.test(l)).slice(0, n).join("\n");
const umaLinha = (t: string) => t.replace(/\s+/g, " ").trim();
const usd = (v: unknown) => `US$ ${Number(v ?? 0).toFixed(2)}`;

export function resumoDaMissao(m: MissaoFim): string {
  if (m.estado === "falhou") return `Missão ${m.id} falhou${m.erro ? `: ${umaLinha(m.erro).slice(0, 300)}` : "."}`;
  const r = m.resultado ?? "";
  if (ehFollowup(m)) {
    const s = secoesDoFollowup(r);
    return [s.proximo && `Próximo passo: ${umaLinha(s.proximo)}`, s.decisao && `Decisão: ${umaLinha(s.decisao)}`].filter(Boolean).join("\n") || primeiras(r, 4);
  }
  return primeiras(r.replace(/^#+\s*/gm, ""), 5) || "Missão concluída sem texto de resultado.";
}

/** Nota de sessão da missão, no formato das sessões do Claude Code. */
export function notaDaMissao(m: MissaoFim, nomeExistente?: string | null): { nome: string; md: string } {
  const inicio = m.iniciada_em ?? m.criada_em;
  const titulo = nomeDeArquivo(semSegredos(`Missão ${m.id} ${m.titulo}`));
  const nome = nomeExistente ?? `${dataLocal(inicio)} ${titulo}.md`;
  const chamados = chamadosDaMissao(m);
  const decisao = ehFollowup(m) ? umaLinha(secoesDoFollowup(m.resultado ?? "").decisao ?? "").split(/(?<=[.!?])\s/)[0] : null;
  const retomar = m.comando_retomar ?? null;
  const md = `---
session_id: ${m.sessao ?? ""}
plataforma: atlas
titulo: ${titulo}
diretorio: atlas
inicio: ${dataLocal(inicio, true)}
fim: ${m.terminada_em ? dataLocal(m.terminada_em, true) : ""}
retomar: ${retomar ?? ""}
chamados: [${chamados.join(", ")}]
missao: ${m.id}
estado: ${m.estado}
custo_usd: ${Number(m.custo_usd ?? 0).toFixed(4)}
tags: [sessao, atlas]
---
# ${titulo}

${retomar ? `\`${retomar}\`` : "Sem sessão para retomar."}

## Resumo
${semSegredos(resumoDaMissao(m))}

## Chamados
${chamados.length ? chamados.map((k) => `- [[${k}]] trabalhado${decisao ? `, ${decisao}` : ""}`).join("\n") : "(nenhum)"}

## Registro
### ${dataLocal(inicio, true)} Missão ${m.id} (${m.estado === "concluida" ? "concluída" : m.estado})
- Agente ${m.agente}${m.modelo ? ` (${m.modelo})` : ""}, autonomia ${m.autonomia ?? "-"}, origem ${m.origem ?? "painel"}${m.contexto_tipo ? `, contexto ${m.contexto_tipo}${m.contexto_ref ? ` ${m.contexto_ref}` : ""}` : ""}.
- ${usd(m.custo_usd)}, ${m.turnos ?? 0} turnos. Gravado pelo Atlas ao fim da missão.${m.entrega ? `\n- Entrega: ${({ execucao: "execução", parcial: "execução parcial", diagnostico: "diagnóstico", falhou: "falhou" } as any)[m.entrega.tipo] ?? m.entrega.tipo}, ${m.entrega.resumo}.${(m.entrega.itens ?? []).map((i) => `\n  - ${i.texto}${i.url ? ` (${i.url})` : ""}`).join("")}` : ""}${m.anexos?.length ? `\n- Anexos (ficam no Atlas, não no vault): ${m.anexos.map((a) => `${a.nome}${a.resumo ? ` (${a.resumo})` : ""}`).join("; ")}.` : ""}

**Resultado:**
${semSegredos(m.resultado ?? (m.erro ? `Falhou: ${m.erro}` : "(sem texto)"))}

**Pedido enviado ao agente:**
${semSegredos(m.pedido).split("\n").map((l) => `> ${l}`).join("\n")}
`;
  // A nota inteira passa pelo mascaramento (entrega, anexos e o que mais vier com cara de credencial).
  return { nome, md: semSegredos(md) };
}

/** Entrada no histórico do chamado (anexada ao fim de "## Histórico"). */
export function entradaChamado(m: MissaoFim, nomeNota: string): string {
  const quando = dataLocal(m.terminada_em ?? new Date(), true);
  const link = `[[${nomeNota.replace(/\.md$/, "")}]]`;
  const cab = `### ${quando} · ${link}`;
  if (m.estado === "falhou") return semSegredos(`${cab}\n**Contexto:** missão ${m.id} do Atlas (${m.titulo}).\n**Desfecho:** a missão falhou${m.erro ? `: ${umaLinha(m.erro).slice(0, 300)}` : ""}. Nada foi feito no chamado.\n`);
  if (ehFollowup(m)) {
    const s = secoesDoFollowup(m.resultado ?? "");
    const curta = blocosDoFollowup(m.resultado ?? "").jira;
    return semSegredos([
      cab,
      `**Contexto:** follow-up feito pelo Atlas (missão ${m.id}, ${usd(m.custo_usd)}, ${m.turnos ?? 0} turnos, só leitura).`,
      s.situacao && `**Situação:** ${umaLinha(s.situacao)}`,
      `**Desfecho:** ${[s.decisao && umaLinha(s.decisao), s.proximo && `Próximo passo: ${umaLinha(s.proximo)}`].filter(Boolean).join(" ")}`,
      curta && `\n**Versão curta sugerida para o ${O.sistema} (o ${O.operador} posta):**\n${curta.split("\n").map((l) => `> ${l}`).join("\n")}`,
    ].filter(Boolean).join("\n") + "\n");
  }
  return semSegredos(`${cab}\n**Contexto:** missão ${m.id} do Atlas: ${umaLinha(m.titulo)}.\n**Desfecho:** ${umaLinha(resumoDaMissao(m)).slice(0, 600)}\n`);
}

export type Evento =
  | { tipo: "comentario"; texto: string; url?: string; quando?: Date }
  | { tipo: "encaminhado"; time: string; motivo?: string; quando?: Date }
  | { tipo: "chamado-aberto"; alerta: string; link?: string; quando?: Date };

/** Linha de um clique do operador, anexada ao histórico do chamado. */
export function linhaDeEvento(e: Evento): string {
  const q = dataLocal(e.quando ?? new Date(), true);
  if (e.tipo === "comentario") return semSegredos(`### ${q} · comentário postado\n**Comentário postado no ${O.sistema}** pelo Atlas, com o clique do ${O.operador}${e.url ? ` ([ver](${e.url}))` : ""}:\n${e.texto.split("\n").map((l) => `> ${l}`).join("\n")}\n`);
  if (e.tipo === "encaminhado") return semSegredos(`### ${q} · encaminhado\n**Encaminhado para ${e.time}** pela tela Encaminhar do Atlas, com a aprovação do ${O.operador}.${e.motivo ? `\n**Motivo:** ${umaLinha(e.motivo)}` : ""}\n`);
  return semSegredos(`### ${q} · aberto a partir de alerta do Grafana\n**Chamado aberto pelo Atlas** com o clique do ${O.operador}, a partir do alerta "${e.alerta}"${e.link ? ` ([regra](${e.link}))` : ""}.\n`);
}

/** Nota nova de chamado, no modelo da skill /sessao-registro. */
export function notaChamadoNova(key: string, link: string, host: string | null = null, familia = ""): string {
  return `---
chave: ${key}
link: ${link}
host: ${host ?? ""}
familia: ${familia}
status_local: aberto
tags: [chamado]
---
# ${key}

[Abrir no ${O.sistema}](${link})

## Histórico
`;
}

/** Anexa a entrada ao fim do arquivo do chamado (o histórico é a última seção), sem tocar no que já existe. */
export function anexarEntrada(atual: string, entrada: string): string {
  const base = atual.replace(/\s+$/, "");
  const comHistorico = /^## Histórico\s*$/m.test(base) ? base : `${base}\n\n## Histórico`;
  return `${comHistorico}\n\n${entrada.replace(/\s+$/, "")}\n`;
}

// ---- leitura (Diário de bordo) ---------------------------------------------------------------

/** Frontmatter simples (chave: valor, listas [a, b]) + corpo. */
export function lerFrontmatter(md: string): { meta: Record<string, string | string[]>; corpo: string } {
  const m = md.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return { meta: {}, corpo: md };
  const meta: Record<string, string | string[]> = {};
  for (const linha of m[1].split("\n")) {
    const kv = linha.match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const v = kv[2].trim();
    meta[kv[1]] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean) : v.replace(/^["']|["']$/g, "");
  }
  return { meta, corpo: md.slice(m[0].length) };
}

/** Texto de uma seção "## Nome" (até a próxima ##). */
export function secao(corpo: string, nome: string): string {
  const re = new RegExp(`^##\\s+${nome}\\s*$([\\s\\S]*?)(?=^##\\s|(?![\\s\\S]))`, "mi");
  return (corpo.match(re)?.[1] ?? "").trim();
}

/** Caminho relativo seguro dentro da pasta do diário (sem .., sem absoluto, só .md). */
export function caminhoSeguro(rel: string): string | null {
  const c = String(rel ?? "").replace(/\\/g, "/");
  if (!c || c.startsWith("/") || c.split("/").some((p) => p === ".." || p === "." || p === "") || !c.endsWith(".md") || c.includes("\0")) return null;
  return c;
}

/** Data de bordo do Atlas: ano.dia-do-ano (o mesmo do relógio da Ponte). */
export function dataDeBordo(d: string | Date): string {
  const x = new Date(d);
  const ini = new Date(x.getFullYear(), 0, 0);
  const dia = Math.floor((x.getTime() - ini.getTime() - (x.getTimezoneOffset() - ini.getTimezoneOffset()) * 60000) / 86400000);
  return `${x.getFullYear()}.${String(dia).padStart(3, "0")}`;
}

// ---- resultado do follow-up (veio de followup.ts) ----

export function secoesDoFollowup(resultado: string): Record<string, string> {
  const out: Record<string, string> = {};
  const partes = resultado.split(/^##\s+/m).slice(1);
  for (const p of partes) {
    const [cab, ...resto] = p.split("\n");
    const nome = cab.trim().toLowerCase()
      .replace(/^para comentar.*$/, "comentar").replace(/^mensagem de teams.*$/, "teams")
      .replace(/^pr[oó]ximo passo.*$/, "proximo").replace(/^situa[cç][aã]o.*$/, "situacao")
      .replace(/^(decis[aã]o|encaminhar ou fechar).*$/, "decisao");
    out[nome] = resto.join("\n").trim();
  }
  return out;
}

/** Os blocos copiáveis de um resultado de follow-up (```jira e ```teams). */
export function blocosDoFollowup(resultado: string): { jira: string | null; teams: string | null } {
  const bloco = (tipo: string) => resultado.match(new RegExp("```" + tipo + "\\s*\\n([\\s\\S]*?)```"))?.[1].trim() || null;
  return { jira: bloco("jira"), teams: bloco("teams") };
}
