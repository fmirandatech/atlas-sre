/**
 * Progresso de uma missão a partir dos eventos da transmissão. Funções puras (testadas):
 * passos (ferramenta -> resultado), raias de subagente, fase atual, rótulo amigável.
 */
export interface Ev { id: string | number; em: string; tipo: string; agente: string | null; dados: any }
export interface Passo { id: string; agente: string | null; nome: string; rotulo: string; inicio: string; fim: string | null; erro: boolean }
export interface Raia { nome: string; tarefa: string; inicio: string; fim: string | null; passos: number; atual: string | null; pendente: boolean }

const ROTULOS: Array<[RegExp, (e: any) => string]> = [
  [/^jira_chamado$/, (e) => `lendo o chamado${e?.key ? ` ${e.key}` : ""}`],
  [/^jira_buscar$|jira_search$/, () => "buscando chamados no Jira"],
  [/^historico$/, (e) => `levantando o histórico${e?.hostname ? ` de ${e.hostname}` : ""}`],
  [/^inventario$/, (e) => `consultando o inventário${e?.busca ? `: ${e.busca}` : ""}`],
  [/^findings_abertos$/, () => "vendo os problemas abertos"],
  [/^memoria$/, (e) => `procurando na memória${e?.termo ? `: ${e.termo}` : ""}`],
  [/^runbook/, () => "lendo um runbook"],
  [/prometheus|query_prom/i, () => "medindo no Prometheus"],
  [/loki/i, () => "lendo logs no Loki"],
  [/^mcp__obsidian__/, () => "pesquisando no Obsidian"],
  [/^mcp__atlassian__confluence/, () => "pesquisando no Confluence"],
  [/^mcp__atlassian__/, () => "consultando o Jira"],
  [/^mcp__grafana/, () => "consultando o Grafana"],
  [/^ssh_comando$/, (e) => `rodando no host${e?.host ? ` ${e.host}` : ""} (com o portão)`],
  [/^propor_encaminhamento$/, () => "propondo o encaminhamento"],
  [/^ler_anexo$/, () => "lendo um anexo"],
  [/swarm/i, () => "olhando o Swarm"],
  [/kube|kubectl/i, () => "olhando o Kubernetes"],
];

export function rotuloFerramenta(nome: string, entrada?: any): string {
  const n = String(nome ?? "").replace(/^mcp__atlas__/, "");
  for (const [re, f] of ROTULOS) if (re.test(n)) return f(entrada ?? {});
  return `usando ${n.replace(/^mcp__[^_]+__/, "").replace(/_/g, " ")}`;
}

/** Pareia cada ferramenta com o próximo resultado do mesmo agente (ordem de chegada). */
export function montarPassos(eventos: Ev[]): Passo[] {
  const passos: Passo[] = [];
  const abertos = new Map<string, Passo[]>();
  for (const e of eventos) {
    const k = e.agente ?? "";
    if (e.tipo === "ferramenta") {
      const p: Passo = { id: String(e.id), agente: e.agente, nome: e.dados?.nome ?? "?", rotulo: rotuloFerramenta(e.dados?.nome, e.dados?.entrada), inicio: e.em, fim: null, erro: false };
      passos.push(p);
      (abertos.get(k) ?? abertos.set(k, []).get(k)!).push(p);
    } else if (e.tipo === "resultado") {
      const p = abertos.get(k)?.shift();
      if (p) { p.fim = e.em; p.erro = !!e.dados?.erro; }
    }
  }
  return passos;
}

/** Uma raia por subagente: o que foi pedido, quantos passos, o que faz agora. */
export function montarRaias(eventos: Ev[], passos: Passo[]): Raia[] {
  const raias: Raia[] = [];
  for (const e of eventos) {
    if (e.tipo !== "subagente") continue;
    const nome = e.dados?.nome ?? "subagente";
    if (e.dados?.fase === "inicio") raias.push({ nome, tarefa: e.dados?.tarefa ?? "", inicio: e.em, fim: null, passos: 0, atual: null, pendente: false });
    else {
      const r = [...raias].reverse().find((x) => x.nome === nome && !x.fim);
      if (r) { r.fim = e.em; r.pendente = /Async agent launched/i.test(String(e.dados?.resumo ?? "")); if (r.pendente) r.fim = null; }
    }
  }
  for (const r of raias) {
    const dele = passos.filter((p) => p.agente === r.nome && p.inicio >= r.inicio && (!r.fim || p.inicio <= r.fim));
    r.passos = dele.length;
    const aberto = [...dele].reverse().find((p) => !p.fim);
    r.atual = aberto?.rotulo ?? null;
  }
  return raias;
}

/** Eventos da última rodada: depois da última mensagem do operador (continuar) ou todos, se não houve. */
export function ultimaRodada(eventos: Ev[]): Ev[] {
  let i = -1;
  eventos.forEach((e, n) => { if (e.tipo === "intervencao") i = n; });
  return i >= 0 ? eventos.slice(i) : eventos;
}

/** Subagentes que ficaram rodando sem o líder esperar (o caso da missão 12), só na última rodada. */
export const subagentesPendentes = (eventos: Ev[]) => {
  const r = ultimaRodada(eventos);
  return montarRaias(r, montarPassos(r)).filter((x) => x.pendente).map((x) => x.nome);
};

export const FASES = ["Na fila", "Entendendo o pedido", "Coletando evidências", "Delegando", "Escrevendo a entrega", "Concluída"] as const;

/** Índice da fase atual (0..5). */
export function faseAtual(eventos: Ev[], estado: string, escrevendo = false): number {
  if (["concluida", "falhou", "cancelada"].includes(estado)) return 5;
  if (estado === "fila") return 0;
  const raias = montarRaias(eventos, montarPassos(eventos));
  if (raias.some((r) => !r.fim)) return 3;
  if (escrevendo) return 4;
  if (eventos.some((e) => e.tipo === "ferramenta" || e.tipo === "subagente")) return 2;
  return 1;
}

/** "1 min 16 s", "42 s", "1 h 3 min". */
export function duracao(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min${s % 60 ? ` ${s % 60} s` : ""}`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

/**
 * Quanto tempo cada fase levou, numa missão encerrada (para o "ver como foi"):
 * na fila (criada -> rodando), entendendo (-> 1ª ferramenta), coletando (-> 1º subagente ou fim),
 * delegando (subagentes), escrevendo (último passo -> fim). Fase sem duração não aparece.
 */
export function duracaoPorFase(eventos: Ev[], criada: string, terminada: string | null): Array<{ fase: string; ms: number }> {
  const t = (s: string) => new Date(s).getTime();
  const fim = terminada ? t(terminada) : (eventos.length ? t(eventos[eventos.length - 1].em) : t(criada));
  const rodando = eventos.find((e) => e.tipo === "estado" && e.dados?.para === "rodando");
  const t1 = rodando ? t(rodando.em) : t(criada);
  const ferr = eventos.find((e) => e.tipo === "ferramenta");
  const t2 = ferr ? t(ferr.em) : fim;
  const subs = eventos.filter((e) => e.tipo === "subagente");
  const t3 = subs.length ? t(subs[0].em) : null;
  const t4 = subs.length ? t(subs[subs.length - 1].em) : null;
  const ultimoPasso = [...eventos].reverse().find((e) => e.tipo === "resultado" || (e.tipo === "subagente" && e.dados?.fase === "fim"));
  const t5 = ultimoPasso ? Math.max(t(ultimoPasso.em), t4 ?? 0) : t2;
  const out = [
    { fase: "Na fila", ms: t1 - t(criada) },
    { fase: "Entendendo o pedido", ms: t2 - t1 },
    { fase: "Coletando evidências", ms: (t3 ?? t5) - t2 },
    ...(t3 != null && t4 != null ? [{ fase: "Delegando", ms: t4 - t3 }] : []),
    { fase: "Escrevendo a entrega", ms: fim - t5 },
  ];
  return out.filter((x) => x.ms >= 1000);
}

// ---- balão de diálogo (fala do agente ao vivo) -----------------------------------------------

/** Tira o markdown da fala (títulos, negrito, crases, tabelas, [[links]]) e junta os espaços. */
export function limparFala(texto: string): string {
  return String(texto ?? "")
    .split("\n")
    .filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l))                 // separador de tabela
    .map((l) => l.replace(/^\s*#{1,6}\s+/, "").replace(/^\s*[-*+]\s+/, "").replace(/^\s*>\s?/, "").replace(/\|/g, " "))
    .join(" ")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/```[a-z]*|`/g, "").replace(/\*\*|__|\*/g, "")
    .replace(/\s+/g, " ").trim();
}

/** Fala longa ou com seção vira "relatório": o balão não digita a entrega inteira. */
export const ehRelatorio = (texto: string) => /^\s*#{1,3}\s/m.test(String(texto ?? "")) || String(texto ?? "").length > 800;

/**
 * O que cabe no balão: as últimas frases até `max` caracteres, cortando no começo de uma frase
 * (ou de uma palavra), com "…" na frente quando cortou. Relatório ganha o prefixo de entrega.
 */
export function trechoDoBalao(texto: string, max = 220): { texto: string; relatorio: boolean } {
  const relatorio = ehRelatorio(texto);
  const limpo = limparFala(texto);
  const prefixo = relatorio ? "Estou escrevendo a entrega: " : "";
  const cabe = max - prefixo.length;
  if (limpo.length <= cabe) return { texto: prefixo + limpo, relatorio };
  const cauda = limpo.slice(-cabe);
  const frase = cauda.search(/(?<=[.!?:;]\s)\S/);
  const corte = frase > 0 && frase < cabe * 0.6 ? frase : Math.max(0, cauda.indexOf(" ") + 1);
  return { texto: `${prefixo}…${cauda.slice(corte)}`, relatorio };
}

export interface SinalFala { agente: string | null; fase: string; em: string; bloco?: number; texto?: string }
export interface Fala { chave: string; agente: string | null; texto: string; aoVivo: boolean }

/**
 * Quem está falando agora:
 *  1. a fala ao vivo mais recente (menos de 20 s), salvo se o evento "texto" completo dela já chegou;
 *  2. senão, a última fala gravada (evento "texto") do líder ou de um subagente;
 *  3. senão, ninguém.
 */
export function falaAtual(falas: SinalFala[], eventos: Ev[], agora: number, janelaMs = 20000): Fala | null {
  const viva = falas.filter((f) => f.fase === "falando" && f.texto && agora - new Date(f.em).getTime() < janelaMs)
    .sort((a, b) => new Date(b.em).getTime() - new Date(a.em).getTime())[0];
  const gravada = [...eventos].reverse().find((e) => e.tipo === "texto" && String(e.dados?.texto ?? "").trim());
  if (viva && (!gravada || new Date(gravada.em).getTime() < new Date(viva.em).getTime())) {
    return { chave: `vivo-${viva.agente ?? ""}-${viva.bloco ?? 0}`, agente: viva.agente, texto: viva.texto!, aoVivo: true };
  }
  if (gravada) {
    // A gravada da mesma fala ao vivo mantém a chave dela: o balão completa o texto sem virar a página.
    const mesma = viva && viva.agente === gravada.agente && limparFala(gravada.dados.texto).startsWith(limparFala(viva.texto!).slice(0, 40));
    return { chave: mesma ? `vivo-${viva!.agente ?? ""}-${viva!.bloco ?? 0}` : `ev-${gravada.id}`, agente: gravada.agente, texto: String(gravada.dados.texto), aoVivo: false };
  }
  return null;
}

/** Quantos caracteres revelar neste quadro: ~45/s, acelerando quando o texto já está muito à frente. */
export function passoDaDigitacao(mostrado: number, alvo: number, dtMs: number, cps = 45): number {
  const falta = alvo - mostrado;
  if (falta <= 0) return 0;
  const ritmo = falta > 160 ? cps * 4 : falta > 60 ? cps * 2 : cps;
  return Math.min(falta, Math.floor((ritmo * dtMs) / 1000));   // 0: espera o próximo quadro
}

/** Nota que a tela acrescenta ao continuar um follow-up (não aparece na conversa). */
export const NOTA_FOLLOWUP = /\n\n\(Responda o que pedi\. No fim, entregue de novo as seções do follow-up[\s\S]*$/;

/**
 * Conversa do operador com o agente depois da entrega: cada intervenção e a resposta que veio
 * depois dela (o último texto do líder antes da próxima intervenção), sem as seções fixas
 * do follow-up, que já aparecem na tela de decisão. Pura, testada.
 */
export function conversaDepoisDaEntrega(eventos: Array<{ id: number; tipo: string; agente: string | null; dados: any }>, lider?: string | null) {
  const out: Array<{ id: number; voce: string; atlas: string | null }> = [];
  for (const e of eventos) {
    if (e.tipo === "intervencao") { out.push({ id: e.id, voce: String(e.dados?.texto ?? "").replace(NOTA_FOLLOWUP, "").trim(), atlas: null }); continue; }
    const ultimo = out[out.length - 1];
    if (!ultimo) continue;
    const doLider = !lider || !e.agente || e.agente === lider;
    if (doLider && e.tipo === "texto") {
      const t = String(e.dados?.texto ?? "").split(/^##\s+Pr[oó]ximo passo/mi)[0].trim();
      if (t) ultimo.atlas = t;
    }
  }
  return out;
}
