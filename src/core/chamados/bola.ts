/**
 * Com quem está a bola de um chamado (porte do legado). As regras que são do cliente (status de
 * espera, rótulo de encaminhado, time próprio, autores automáticos) vêm do mapeamento do pacote.
 */
import type { MapaChamados } from "./mapeamento.ts";

export interface Comentario { autor: string; em: string; texto: string }
export interface ChamadoBola { status: string; assignee: string | null; reporter: string | null; labels: string[]; team: string | null; updated: string; comentarios: Comentario[] }
export interface Bola { com: "comigo" | "outro"; quem: string | null; motivo: string; desde: string }

/** "@Maria Souza dos Santos , pode seguir" -> ["Maria Souza dos Santos"] */
export function mencoes(texto: string): string[] {
  const out = new Set<string>();
  for (const m of texto.matchAll(/@([A-ZÀ-Ý][\wÀ-ÿ]+(?: (?:d[aeo]s? |e )?[A-ZÀ-Ý][\wÀ-ÿ]+){0,4})/g)) out.add(m[1].trim());
  return [...out];
}

const re = (s: string | undefined) => (s ? new RegExp(s, "i") : null);

export function bolaDoChamado(c: ChamadoBola, eu: string, regras: MapaChamados["bola"]): Bola {
  const automacao = re(regras.automacao) ?? /automation|automação|bot\b/i;
  const humanos = c.comentarios.filter((x) => !automacao.test(x.autor));
  const ultimo = humanos.at(-1) ?? null;
  const desde = ultimo?.em ?? c.updated;
  const aguardando = re(regras.status_aguardando);
  if (aguardando?.test(c.status)) {
    const quem = c.reporter && c.reporter !== eu ? c.reporter : "requisitante";
    return { com: "outro", quem, motivo: `status ${c.status}`, desde };
  }
  const encaminhado = re(regras.rotulo_encaminhado);
  const proprio = re(regras.time_proprio);
  if (encaminhado && c.labels.some((l) => encaminhado.test(l)) && c.team && !(proprio?.test(c.team))) {
    return { com: "outro", quem: c.team, motivo: `encaminhado ao time ${c.team}`, desde };
  }
  if (ultimo && ultimo.autor !== eu) return { com: "comigo", quem: null, motivo: `${ultimo.autor} comentou por último`, desde };
  if (ultimo && ultimo.autor === eu) {
    const men = mencoes(ultimo.texto).filter((n) => n !== eu);
    const quem = men[0] ?? (c.assignee && c.assignee !== eu ? c.assignee : c.reporter && c.reporter !== eu ? c.reporter : null);
    if (quem) return { com: "outro", quem, motivo: "meu comentário foi o último", desde };
    return { com: "comigo", quem: null, motivo: "meu comentário foi o último, sem ninguém a esperar", desde };
  }
  if (c.assignee === eu || !c.assignee) return { com: "comigo", quem: null, motivo: "atribuído a mim, sem comentários", desde };
  return { com: "outro", quem: c.assignee, motivo: "atribuído a outra pessoa", desde };
}

/** Dias (fracionários, como no legado) desde a data. */
export function diasDesde(iso: string, agora = new Date()): number {
  return Math.max(0, (agora.getTime() - new Date(iso).getTime()) / 86_400_000);
}
