/**
 * Cartões de iniciativa (plano 5B, item 5): a tripulação sugere trabalho a partir do que o Atlas já
 * vigia (pipeline que falhou, alerta disparando). O operador despacha ou diz "agora não" (some por 24 h).
 * Nada roda sozinho: a sugestão vira missão só com o clique. Montagem pura; a leitura fica nas rotas.
 */
export interface Membro { id: string; nome: string; cargo?: string | null }
export interface Iniciativa { chave: string; agente: string; agente_nome: string; titulo: string; motivo: string; pedido: string; contexto_tipo: string; contexto_ref: string }

export function escolherAgente(trip: Membro[], trabalho: RegExp): Membro {
  return trip.find((m) => m.id !== "atlas" && (trabalho.test(m.id) || trabalho.test(m.cargo ?? "") || trabalho.test(m.nome))) ?? trip.find((m) => m.id === "atlas") ?? { id: "atlas", nome: "Atlas" };
}

const GRAVES = /^(critical|crit|critica|crítica|high|alta|error|erro|page)$/i;
const DIAS_PIPELINE = 3;

export function montarIniciativas(e: {
  falhas: any[]; alertas: any[]; missoes: { contexto_tipo: string | null; contexto_ref: string | null }[];
  dispensadas: string[]; tripulacao: Membro[]; agora?: Date;
}): Iniciativa[] {
  const agora = e.agora ?? new Date();
  const comMissao = new Set(e.missoes.map((m) => `${m.contexto_tipo}:${m.contexto_ref}`));
  const fora = new Set(e.dispensadas);
  const out: Iniciativa[] = [];

  const plantao = escolherAgente(e.tripulacao, /alerta|plant|sre|incid/i);
  for (const a of e.alertas) {
    if (!GRAVES.test(String(a.severidade)) || a.chamado_key) continue;
    const chave = `grafana:${a.chave}`;
    if (fora.has(chave) || comMissao.has(chave)) continue;
    const resumo = String(a.dados?.resumo ?? a.dados?.alertname ?? a.chave).slice(0, 160);
    out.push({ chave, agente: plantao.id, agente_nome: plantao.nome, titulo: `Alerta ${a.severidade}: ${resumo}`,
      motivo: "alerta grave disparando, sem missão nem chamado", contexto_tipo: "grafana", contexto_ref: a.chave,
      pedido: "Faça a primeira análise deste alerta: impacto, causa provável com evidência e o próximo passo." });
  }

  const vigia = escolherAgente(e.tripulacao, /pipeline|vigia|\bci\b|build/i);
  const vistos = new Set<string>();
  for (const f of [...e.falhas].sort((x, y) => String(y.falhou_em).localeCompare(String(x.falhou_em)))) {
    if ((agora.getTime() - new Date(f.falhou_em).getTime()) / 86400000 > DIAS_PIPELINE) continue;
    const pip = `${f.projeto_caminho}#${f.pipeline_id}`;
    if (vistos.has(pip)) continue;
    vistos.add(pip);
    const chave = `pipeline:${f.id}`;
    if (fora.has(chave) || comMissao.has(chave)) continue;
    out.push({ chave, agente: vigia.id, agente_nome: vigia.nome, titulo: `Pipeline quebrou em ${f.projeto_caminho} (${f.ref ?? "?"}, job ${f.job_nome ?? "?"})`,
      motivo: f.dica ? `triagem: ${String(f.dica).slice(0, 160)}` : `falha de ${f.classe === "infra" ? "infraestrutura" : f.classe === "aplicacao" ? "aplicação" : "causa indefinida"}`,
      contexto_tipo: "pipeline", contexto_ref: String(f.id),
      pedido: "Investigue esta falha de pipeline: a causa com evidência (linha do log e trecho de configuração) e a correção recomendada." });
  }
  return out.slice(0, 8);
}
