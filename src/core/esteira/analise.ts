/**
 * Análise por IA de uma falha de pipeline: uma chamada só, sem ferramentas, com saída em JSON.
 * Híbrido (decidido com o operador):
 *  - automático só na 1ª vez de cada (projeto, job, assinatura), dentro do teto diário;
 *  - a repetição reaproveita a análise já feita (custo zero);
 *  - o resto pelo botão "analisar" da estação Esteira (também respeita o teto).
 * O texto para quem disparou é só sugestão: o Atlas não envia nada.
 */
import { ambienteDaIA, pastaDaMissao } from "../motores/ambiente.ts";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { q } from "../../db/client.ts";
import { config } from "../../config.ts";
import { lerConfiguracao } from "../configuracao.ts";
import { hashDe } from "./assinatura.ts";
import { mapaParaMissao } from "./cadastro.ts";

export interface Analise { classe: "infra" | "aplicacao" | "indefinida"; causa: string; correcao: string; mensagem: string | null; repo_sugerido: string | null; confianca: string }

export const chaveDedup = (f: { provedor: string; projeto_id: string; job_nome: string | null; assinatura_hash: string }) =>
  hashDe(`${f.provedor}|${f.projeto_id}|${f.job_nome ?? ""}|${f.assinatura_hash}`);

const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["classe", "causa", "correcao", "mensagem", "repo_sugerido", "confianca"],
  properties: {
    classe: { type: "string", enum: ["infra", "aplicacao", "indefinida"], description: "infra = runner, rede, registry, disco, certificado, imagem base, template de pipeline do DevOps; aplicacao = código, testes, dependências ou configuração da squad" },
    causa: { type: "string", description: "1 a 3 frases, com a evidência do log" },
    correcao: { type: "string", description: "o que fazer, concreto (comando, arquivo, variável); se for de infra, onde mora a correção" },
    mensagem: { type: ["string", "null"], description: "só se for de aplicação: 2 a 5 linhas em 1ª pessoa, sem travessão, para mandar a quem disparou" },
    repo_sugerido: { type: ["string", "null"], description: "caminho de um dos repositórios do operador onde a correção de infra mora, ou null" },
    confianca: { type: "string", enum: ["alta", "media", "baixa"] },
  },
};

/** Validação da saída do modelo (pura, testada): nada de travessão no texto para a squad. */
export function validarAnalise(x: any): Analise | null {
  if (!x || typeof x !== "object") return null;
  if (!["infra", "aplicacao", "indefinida"].includes(x.classe)) return null;
  const txt = (v: any, max: number) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s*[—–]\s*/g, ", ").slice(0, max) : null);
  const causa = txt(x.causa, 1200), correcao = txt(x.correcao, 1500);
  if (!causa || !correcao) return null;
  return { classe: x.classe, causa, correcao, mensagem: x.classe === "aplicacao" ? txt(x.mensagem, 900) : null, repo_sugerido: txt(x.repo_sugerido, 200), confianca: ["alta", "media", "baixa"].includes(x.confianca) ? x.confianca : "baixa" };
}

export async function gastoDeHoje(): Promise<number> {
  const [r] = await q<any>(`SELECT coalesce(sum(custo_usd),0)::float AS g FROM atlas.esteira_analises WHERE criada_em >= date_trunc('day', now())`);
  return Number(r.g);
}

function prompt(f: any, mapa: string, operador: string): string {
  return `Falha de pipeline vigiada pelo Atlas (assistente DevOps de ${operador}).
Projeto: ${f.projeto_caminho}${f.squad ? ` (squad ${f.squad})` : ""}. Ramo: ${f.ref ?? "?"}. Origem do pipeline: ${f.origem_pipeline ?? "?"}.
Job: ${f.job_nome ?? "(falha do pipeline, sem job)"}${f.stage ? `, stage ${f.stage}` : ""}${f.runner ? `, runner ${f.runner}` : ""}. Motivo do GitLab: ${f.failure_reason ?? "?"}. Disparado por: ${f.disparado_por ?? "?"}.
Triagem por regra: ${f.classe}${f.regra ? ` (${f.regra})` : ""}${f.dica ? `: ${f.dica}` : ""}.
Linha do erro: ${f.linha_erro ?? "?"}
${mapa ? `\n${mapa}\n` : ""}
Fim do log (segredos já mascarados):
<log>
${String(f.trecho ?? "").slice(-7000)}
</log>

Diga a causa com a evidência do log, se é de infraestrutura (é com o DevOps de ${operador}) ou da aplicação (é com a squad), e a correção concreta. Se for de aplicação, escreva a mensagem que ${operador} vai mandar para ${f.disparado_por ? `@${f.disparado_por}` : "quem disparou"}: curta, 1ª pessoa do singular, sem travessão, sem emoji, com o que quebrou e o que fazer. Se o log não basta, diga o que falta olhar e use confianca baixa. Responda só no formato pedido.`;
}

/**
 * Analisa (ou reaproveita) a falha `id`. Não lança: devolve o motivo quando não analisa
 * (teto, IA automática desligada, erro do modelo).
 */
export async function analisarFalha(id: number, origem: "auto" | "botao", o: { soReaproveitar?: boolean } = {}): Promise<{ ok: boolean; analise_id?: number; reaproveitada?: boolean; custo_usd?: number; motivo?: string }> {
  const [f] = await q<any>(`SELECT f.*, s.nome AS squad FROM atlas.esteira_falhas f LEFT JOIN atlas.squads s ON s.id=f.squad_id WHERE f.id=$1`, [id]);
  if (!f) return { ok: false, motivo: "falha não existe" };
  const chave = chaveDedup(f);
  const [ja] = await q<any>(`SELECT id FROM atlas.esteira_analises WHERE chave_dedup=$1`, [chave]);
  if (ja) {
    await q(`UPDATE atlas.esteira_falhas SET analise_id=$1 WHERE id=$2`, [ja.id, id]);
    return { ok: true, analise_id: Number(ja.id), reaproveitada: true, custo_usd: 0 };
  }
  if (o.soReaproveitar) return { ok: false, motivo: "sem análise anterior desta assinatura" };
  const cfg = lerConfiguracao();
  if (origem === "auto" && !cfg.esteira.ia_automatica) return { ok: false, motivo: "análise automática desligada" };
  const gasto = await gastoDeHoje();
  if (gasto + cfg.esteira.teto_por_analise_usd > cfg.esteira.teto_diario_usd) {
    return { ok: false, motivo: `teto diário da esteira atingido (US$ ${gasto.toFixed(2)} de ${cfg.esteira.teto_diario_usd.toFixed(2)}); aumente na Configuração ou espere amanhã` };
  }
  // Mesma regra das missões: pasta do pacote, ambiente limpo, sem token de assinatura.
  const pasta = pastaDaMissao();
  const env = ambienteDaIA(pasta, config.agent.apiKey ? { ANTHROPIC_API_KEY: config.agent.apiKey } : {});
  const modelo = cfg.motores.claude.perfis.forte;
  let last: any = null;
  try {
    for await (const m of query({
      prompt: prompt(f, await mapaParaMissao(), cfg.operador),
      options: {
        systemPrompt: "Você é o analista de CI/CD do Atlas, um assistente DevOps. Responde em português do Brasil, direto, com evidência do log. Não inventa o que o log não mostra.",
        settingSources: [], permissionMode: "dontAsk", allowedTools: [], tools: [], maxTurns: 4,
        outputFormat: { type: "json_schema", schema: SCHEMA as Record<string, unknown> },
        model: modelo, maxBudgetUsd: cfg.esteira.teto_por_analise_usd, cwd: pasta, env,
      } as any,
    })) if (m.type === "result") last = m;
  } catch (e: any) { if (!last) return { ok: false, motivo: `o modelo falhou: ${e?.message ?? e}` }; }
  const custo = typeof last?.total_cost_usd === "number" ? last.total_cost_usd : 0;
  let bruto = last?.structured_output;
  if (!bruto && typeof last?.result === "string") { try { bruto = JSON.parse(last.result.match(/\{[\s\S]*\}/)?.[0] ?? "null"); } catch { bruto = null; } }
  const a = last?.subtype === "success" ? validarAnalise(bruto) : null;
  if (!a) {
    // Registra o custo mesmo sem análise válida, para o teto diário valer.
    if (custo) await q(`INSERT INTO atlas.esteira_analises (chave_dedup, classe, causa, correcao, origem, modelo, custo_usd, falha_exemplo, confianca)
      VALUES ($1,'indefinida','(o modelo não devolveu uma análise válida)','abrir o log ou despachar uma missão',$2,$3,$4,$5,'baixa') ON CONFLICT (chave_dedup) DO NOTHING`, [`erro:${chave}:${Date.now()}`, origem, modelo, custo, id]);
    return { ok: false, motivo: `análise inválida (${last?.subtype ?? "sem resultado"}${last?.subtype === "success" ? `: ${String(last?.result ?? "").slice(0, 160)}` : ""})`, custo_usd: custo };
  }
  const [r] = await q<any>(`INSERT INTO atlas.esteira_analises (chave_dedup, classe, causa, correcao, mensagem, repo_sugerido, confianca, origem, modelo, custo_usd, falha_exemplo)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (chave_dedup) DO UPDATE SET chave_dedup=EXCLUDED.chave_dedup RETURNING id`,
    [chave, a.classe, a.causa, a.correcao, a.mensagem, a.repo_sugerido, a.confianca, origem, modelo, custo, id]);
  // A análise vale para a falha e para as repetições abertas da mesma assinatura.
  await q(`UPDATE atlas.esteira_falhas SET analise_id=$1 WHERE provedor=$2 AND projeto_id=$3 AND coalesce(job_nome,'')=coalesce($4,'') AND assinatura_hash=$5`,
    [r.id, f.provedor, f.projeto_id, f.job_nome, f.assinatura_hash]);
  return { ok: true, analise_id: Number(r.id), custo_usd: custo };
}
