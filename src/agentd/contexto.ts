/**
 * Contexto inicial de uma conversa: o que o operador clicou na ponte vira o
 * primeiro bloco do prompt (pacote do caso, frente com a bola, cobrança).
 * Só leitura no banco do Atlas.
 */
import { q } from "../db/client.ts";
import { atlasConfig } from "../core/configuracao.ts";
import { doPacote } from "../core/pacote.ts";

const OP = atlasConfig.operador;

/** Tipos do núcleo; pacotes podem declarar outros (ex.: "chamado"). */
export type TipoContexto = "caso" | "frente" | "cobranca" | "geral" | "pipeline" | (string & {});

/** Falha de pipeline vigiada (estação Esteira): o job, a triagem grátis e o fim do log, sem segredo. */
async function contextoPipeline(ref: string): Promise<{ titulo: string; texto: string }> {
  const [f] = await q<any>(`SELECT f.*, s.nome AS squad, r.papel AS repo_papel FROM atlas.esteira_falhas f
      LEFT JOIN atlas.squads s ON s.id=f.squad_id LEFT JOIN atlas.repositorios r ON r.id=f.repositorio_id WHERE f.id=$1`, [Number(ref)]);
  if (!f) return { titulo: `falha ${ref}`, texto: `${OP} abriu a missão sobre a falha de pipeline ${ref}, que não está mais no Atlas.` };
  const classe = ({ infra: "infraestrutura (é com o DevOps)", aplicacao: "aplicação (é com a squad)", indefinida: "ainda indefinida" } as any)[f.classe];
  return {
    titulo: `${f.projeto_caminho.split("/").pop()} · ${f.job_nome ?? "pipeline"}`,
    texto: `Contexto: ${OP} clicou numa falha de pipeline vigiada pelo Atlas.
Projeto: ${f.projeto_caminho}${f.squad ? ` (squad ${f.squad})` : ""}${f.repo_papel ? `, repositório de ${f.repo_papel} do operador` : ""}. Ramo: ${f.ref ?? "?"}. Pipeline: ${f.pipeline_url ?? f.pipeline_id}.
Job: ${f.job_nome ?? "(sem job: falha do pipeline)"}${f.stage ? `, stage ${f.stage}` : ""}${f.runner ? `, runner ${f.runner}` : ""}. Motivo do GitLab: ${f.failure_reason ?? "?"}. Disparado por: ${f.disparado_por ?? "?"}.
Triagem grátis do Atlas: ${classe}${f.regra ? ` pela regra ${f.regra}` : ""}${f.dica ? `. Dica: ${f.dica}` : ""}.
Linha do erro: ${f.linha_erro ?? "?"}
Fim do log (segredos mascarados):
\`\`\`
${String(f.trecho ?? "").slice(-6000)}
\`\`\`
Entregue: a causa com a evidência do log; se é infraestrutura ou aplicação; a correção sugerida (se for de infra, em qual repositório do operador ela mora); e, se for de aplicação, uma mensagem curta (2 a 5 linhas, em 1ª pessoa, sem travessão) que ${OP} possa mandar para ${f.disparado_por ?? "quem disparou o pipeline"}. Não comente em lugar nenhum, não dispare pipeline e não escreva no repositório.`,
  };
}

export async function montarContexto(tipo: TipoContexto, ref: string | null): Promise<{ titulo: string; texto: string }> {
  if (tipo === "pipeline" && ref) return contextoPipeline(ref);
  if (ref && !["caso", "frente", "cobranca", "geral", "pipeline"].includes(tipo)) {
    const doPac = await doPacote.contexto(tipo, ref);
    if (doPac) return doPac;
  }
  if (tipo === "caso" && ref) {
    const [c] = await q<any>(
      `SELECT c.chave, c.titulo, c.severity, c.classe, c.hostname, c.cluster, c.chave_chamado,
              (SELECT pacote FROM atlas.pacotes WHERE caso_id=c.id AND status='ok' ORDER BY criado_em DESC LIMIT 1) AS pacote,
              (SELECT json_agg(json_build_object('titulo', f.titulo, 'severity', f.severity, 'desde', f.first_seen, 'evidencia', f.evidencia))
                 FROM atlas.findings f WHERE f.status='aberto' AND f.fingerprint = ANY(c.fingerprints)) AS sinais
         FROM atlas.casos c WHERE c.chave=$1`, [ref]);
    if (!c) return { titulo: ref, texto: `${OP} abriu a conversa sobre o caso ${ref}, que não está mais aberto no Atlas.` };
    return {
      titulo: c.titulo,
      texto: `Contexto: ${OP} clicou no caso "${c.titulo}" (chave ${c.chave}, severidade ${c.severity}, ${c.classe === "prod" ? "produção" : c.classe}).
${c.chave_chamado ? `Chamado: ${c.chave_chamado}.` : ""}${c.hostname ? ` Host: ${c.hostname}.` : ""}${c.cluster ? ` Cluster: ${c.cluster}.` : ""}
Sinais abertos: ${JSON.stringify(c.sinais ?? [])}
Pacote do investigador (o que o Atlas já concluiu): ${c.pacote ? JSON.stringify(c.pacote) : "ainda não investigado"}`,
    };
  }

  if ((tipo === "frente" || tipo === "cobranca") && ref) {
    const [r] = await q<any>(`SELECT dados, sintese FROM atlas.frentes_runs WHERE status IN ('ok','parcial') ORDER BY id DESC LIMIT 1`);
    const lista = tipo === "frente" ? r?.dados?.frentes : r?.dados?.cobrancas;
    const item = (lista ?? []).find((x: any) => x.id === ref);
    const sint = ((tipo === "frente" ? r?.sintese?.frentes : r?.sintese?.cobrancas) ?? []).find((x: any) => x.id === ref);
    if (!item) return { titulo: ref, texto: `${OP} abriu a conversa sobre ${ref}, que não está na última montagem de frentes.` };
    return {
      titulo: item.titulo ?? ref,
      texto: `Contexto: ${OP} clicou na ${tipo === "frente" ? "frente" : "cobrança"} "${item.titulo}" (${ref}).
Fatos coletados: ${JSON.stringify(item).slice(0, 6000)}
Síntese do Atlas: ${sint ? JSON.stringify(sint) : "não há"}`,
    };
  }

  return { titulo: "Conversa geral", texto: "Contexto: conversa geral, sem item selecionado no painel." };
}
