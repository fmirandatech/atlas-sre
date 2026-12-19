/** Esteira: agrupar as falhas por squad e projeto e montar o texto para quem disparou. Puras, testadas. */

export interface FalhaResumo {
  id: number; projeto_caminho: string; squad: string | null; squad_id: number | null; repositorio_id: number | null; repo_papel: string | null;
  ref: string | null; job_nome: string | null; job_url: string | null; pipeline_url: string | null; disparado_por: string | null;
  linha_erro: string | null; dica: string | null; classe: "infra" | "aplicacao" | "indefinida"; regra: string | null;
  status: string; falhou_em: string; vezes: number; assinatura_hash: string; stage?: string | null; runner?: string | null; failure_reason?: string | null;
  analise?: { classe: "infra" | "aplicacao" | "indefinida"; causa: string; correcao: string; mensagem: string | null; repo_sugerido: string | null; confianca: string; origem: string; custo_usd: string | number } | null;
}

/** A classe que vale: a da análise por IA, quando houver; senão a da triagem por regra. */
export const classeFinal = (f: FalhaResumo) => f.analise?.classe ?? f.classe;

export const ROTULO_CLASSE = { infra: "infra", aplicacao: "aplicação", indefinida: "a definir" } as const;
export const nomeCurto = (caminho: string) => caminho.split("/").pop() ?? caminho;

/**
 * Agrupa por squad (ou "Seus repositórios") e, dentro, junta a mesma falha repetida
 * (projeto + job + assinatura): fica a mais recente, com quantas vezes aconteceu.
 */
export function agruparFalhas(falhas: FalhaResumo[]) {
  const grupos = new Map<string, { chave: string; nome: string; itens: FalhaResumo[]; infra: number; aplicacao: number; indefinida: number }>();
  const vistos = new Set<string>();
  for (const f of [...falhas].sort((a, b) => b.falhou_em.localeCompare(a.falhou_em))) {
    const dedup = `${f.projeto_caminho}|${f.job_nome ?? ""}|${f.assinatura_hash}|${f.status}`;
    if (vistos.has(dedup)) continue;
    vistos.add(dedup);
    const chave = f.squad_id != null ? `s${f.squad_id}` : "repos";
    const g = grupos.get(chave) ?? { chave, nome: f.squad ?? "Seus repositórios", itens: [], infra: 0, aplicacao: 0, indefinida: 0 };
    g.itens.push(f); g[classeFinal(f)]++;
    grupos.set(chave, g);
  }
  // Grupos com mais falha de infra primeiro (é o que é com o DevOps), depois por volume.
  return [...grupos.values()].sort((a, b) => b.infra - a.infra || b.itens.length - a.itens.length || a.nome.localeCompare(b.nome));
}

/** Texto curto, em 1ª pessoa e sem travessão, para o operador mandar a quem disparou o pipeline. */
export function textoParaQuemDisparou(f: FalhaResumo): string {
  if (f.analise?.mensagem) return f.analise.mensagem;
  const quem = f.disparado_por ? `Oi @${f.disparado_por}, ` : "Oi, ";
  const onde = `o job ${f.job_nome ?? "do pipeline"} do ${nomeCurto(f.projeto_caminho)}${f.ref ? ` no ramo ${f.ref}` : ""} falhou`;
  const erro = f.linha_erro ? `: ${f.linha_erro.replace(/\s+/g, " ").slice(0, 220)}` : ".";
  const dica = f.dica ? `\nPelo que vi, ${f.dica.charAt(0).toLowerCase()}${f.dica.slice(1)}.` : "";
  const link = f.job_url ?? f.pipeline_url;
  return `${quem}${onde}${erro.endsWith(".") ? erro : `${erro}.`}${dica}${link ? `\nLog: ${link}` : ""}\nSe precisar de ajuda do DevOps, me chama.`;
}
