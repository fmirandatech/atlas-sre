#!/usr/bin/env node
/**
 * Vigia de pipelines (estação da Frota). A cada rodada:
 *  1. atualiza a lista de projetos das origens das squads ativas (cache de 6 h) e soma os repositórios com "vigiar";
 *  2. lê, por projeto com atividade recente, os pipelines atualizados desde o cursor;
 *  3. pipeline com falha: lê os jobs que falharam e o fim do log de cada um, tira a assinatura e faz a triagem grátis;
 *  4. pipeline com sucesso no mesmo ramo: marca como resolvidas as falhas anteriores.
 * Só leitura no GitLab/GitHub. Nada de IA aqui (a análise por IA é outra etapa).
 */
import { q, pool } from "../../db/client.ts";
import { doPacote } from "../pacote.ts";
import { montarProvedores } from "./cadastro.ts";
import { limparLog, linhaDeErro, normalizar, hashDe, trechoParaGuardar, mascararSegredos } from "./assinatura.ts";
import { triar } from "./triagem.ts";
import { analisarFalha } from "./analise.ts";
import type { ProvedorCI, PipelineCI, JobCI } from "./tipos.ts";

export const LIMITES = { projetosPorRodada: 80, atividadeDias: 3, cacheProjetosHoras: 6, primeiraLeituraHoras: 24, folgaMin: 10, logBytes: 64 * 1024, trechoBytes: 8 * 1024 };

interface Alvo { provedor: string; projeto_id: string; caminho: string; url: string | null; squad_id: number | null; repositorio_id: number | null }

/** Nome curto do projeto (última parte do caminho), para tirar da assinatura. */
const nomeCurto = (caminho: string) => caminho.split("/").pop() ?? caminho;

async function atualizarProjetos(provs: Map<string, ProvedorCI>, log: (s: string) => void) {
  const origens = await q<any>(`SELECT o.id, o.squad_id, o.provedor, o.caminho, o.externo_id, o.incluir_subgrupos
      FROM atlas.squad_origens o JOIN atlas.squads s ON s.id=o.squad_id AND s.ativo
     WHERE NOT EXISTS (SELECT 1 FROM atlas.esteira_projetos p WHERE p.squad_id=o.squad_id AND p.provedor=o.provedor AND p.listado_em > now() - make_interval(hours => $1))`, [LIMITES.cacheProjetosHoras]);
  for (const o of origens) {
    const p = provs.get(o.provedor);
    if (!p?.listarProjetos) continue;
    try {
      const lista = await p.listarProjetos({ externo_id: o.externo_id, caminho: o.caminho, incluir_subgrupos: o.incluir_subgrupos });
      for (const x of lista) {
        await q(`INSERT INTO atlas.esteira_projetos (provedor, projeto_id, caminho, url, squad_id, atividade_em, listado_em) VALUES ($1,$2,$3,$4,$5,$6,now())
                 ON CONFLICT (provedor, projeto_id) DO UPDATE SET caminho=EXCLUDED.caminho, url=EXCLUDED.url, squad_id=EXCLUDED.squad_id, atividade_em=EXCLUDED.atividade_em, listado_em=now()`,
          [o.provedor, x.id, x.caminho, x.url, o.squad_id, x.atividade_em]);
      }
      log(`origem ${o.caminho}: ${lista.length} projetos`);
    } catch (e: any) { log(`origem ${o.caminho}: ${e.message}`); }
  }
  // Repositórios com papel marcados para vigiar entram como projeto próprio.
  await q(`INSERT INTO atlas.esteira_projetos (provedor, projeto_id, caminho, url, repositorio_id, atividade_em, listado_em)
           SELECT provedor, externo_id, caminho, url, id, now(), now() FROM atlas.repositorios WHERE vigiar AND externo_id IS NOT NULL
           ON CONFLICT (provedor, projeto_id) DO UPDATE SET repositorio_id=EXCLUDED.repositorio_id, atividade_em=now()`);
  // Repositório que deixou de ser vigiado (e não é de squad) sai da lista.
  await q(`DELETE FROM atlas.esteira_projetos p WHERE p.squad_id IS NULL AND NOT EXISTS (SELECT 1 FROM atlas.repositorios r WHERE r.id=p.repositorio_id AND r.vigiar)`);
}

async function alvosDaRodada(): Promise<Alvo[]> {
  return q<any>(`SELECT p.provedor, p.projeto_id, p.caminho, p.url, p.squad_id, p.repositorio_id
      FROM atlas.esteira_projetos p
      LEFT JOIN atlas.squads s ON s.id=p.squad_id
      LEFT JOIN atlas.esteira_cursores c ON c.provedor=p.provedor AND c.projeto_id=p.projeto_id
     WHERE (p.squad_id IS NULL OR s.ativo) AND (p.repositorio_id IS NOT NULL OR p.atividade_em > now() - make_interval(days => $1))
     ORDER BY c.lido_em NULLS FIRST LIMIT $2`, [LIMITES.atividadeDias, LIMITES.projetosPorRodada]);
}

/** Uma falha pronta para gravar, a partir do job e do fim do log. Pura (exceto o hash), testada. */
export function montarFalha(a: { caminho: string }, pl: PipelineCI, job: JobCI | null, logBruto: string, regras = doPacote.regrasTriagem()) {
  const linhas = limparLog(logBruto);
  const linha = job ? mascararSegredos(linhaDeErro(linhas)) : "pipeline falhou sem job com falha (erro no .gitlab-ci.yml, pipeline filho ou job cancelado)";
  const trecho = trechoParaGuardar(linhas, LIMITES.trechoBytes);
  const t = job ? triar({ failure_reason: job.failure_reason, linha, trecho }, regras) : { classe: "indefinida" as const, regra: "pipeline-sem-job", dica: "abrir o pipeline e ver o erro de configuração", papel: null };
  const assinatura = t.regra ? `${t.regra}: ${normalizar(linha, { ref: pl.ref, projeto: nomeCurto(a.caminho) }).slice(0, 200)}` : normalizar(linha, { ref: pl.ref, projeto: nomeCurto(a.caminho) });
  // A chave de agrupamento usa a regra quando houver (falhas de disco iguais em logs diferentes viram uma).
  const chave = t.regra && !t.regra.startsWith("motivo:") ? t.regra : `${t.regra ?? ""}|${normalizar(linha, { ref: pl.ref, projeto: nomeCurto(a.caminho) })}`;
  return { linha, trecho, triagem: t, assinatura, assinatura_hash: hashDe(chave) };
}

async function vigiarProjeto(p: ProvedorCI, a: Alvo, log: (s: string) => void): Promise<{ novas: number; resolvidas: number }> {
  const [c] = await q<any>(`SELECT visto_ate FROM atlas.esteira_cursores WHERE provedor=$1 AND projeto_id=$2`, [a.provedor, a.projeto_id]);
  const desde = c ? new Date(new Date(c.visto_ate).getTime() - LIMITES.folgaMin * 60_000) : new Date(Date.now() - LIMITES.primeiraLeituraHoras * 3600_000);
  const pipelines = await p.pipelinesDesde!(a.projeto_id, desde);
  let novas = 0, resolvidas = 0, visto = c ? new Date(c.visto_ate) : desde;
  // Do mais antigo para o mais novo: um sucesso depois de uma falha resolve a falha.
  for (const pl of [...pipelines].sort((x, y) => x.atualizado_em.localeCompare(y.atualizado_em))) {
    if (new Date(pl.atualizado_em) > visto) visto = new Date(pl.atualizado_em);
    if (pl.status === "sucesso") {
      const r = await q(`UPDATE atlas.esteira_falhas SET status='resolvida', resolvida_em=$4 WHERE provedor=$1 AND projeto_id=$2 AND ref=$3 AND status='aberta' AND falhou_em < $4 RETURNING id`,
        [a.provedor, a.projeto_id, pl.ref, pl.atualizado_em]);
      resolvidas += r.length;
      continue;
    }
    if (pl.status !== "falhou") continue;
    const [ja] = await q<any>(`SELECT 1 FROM atlas.esteira_falhas WHERE provedor=$1 AND projeto_id=$2 AND pipeline_id=$3 LIMIT 1`, [a.provedor, a.projeto_id, pl.id]);
    if (ja) continue;
    const jobs = (await p.jobsComFalha!(a.projeto_id, pl.id)).filter((j) => !j.permite_falha);
    for (const job of jobs.length ? jobs : [null]) {
      let bruto = "";
      if (job) { try { bruto = await p.fimDoLog!(a.projeto_id, job.id, LIMITES.logBytes); } catch (e: any) { bruto = `(não consegui ler o log: ${e.message})`; } }
      const f = montarFalha(a, pl, job, bruto);
      const r = await q(`INSERT INTO atlas.esteira_falhas (provedor, projeto_id, projeto_caminho, squad_id, repositorio_id, pipeline_id, pipeline_url, ref, sha, origem_pipeline,
          disparado_por, job_id, job_nome, job_url, stage, runner, failure_reason, linha_erro, assinatura, assinatura_hash, classe, regra, dica, trecho, falhou_em)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
        ON CONFLICT (provedor, projeto_id, pipeline_id, job_id) DO NOTHING RETURNING id`,
        [a.provedor, a.projeto_id, a.caminho, a.squad_id, a.repositorio_id, pl.id, pl.url, pl.ref, pl.sha, pl.origem,
          job?.disparado_por ?? pl.disparado_por ?? null, job?.id ?? "", job?.nome ?? null, job?.url ?? null, job?.stage ?? null, job?.runner ?? null, job?.failure_reason ?? null,
          f.linha, f.assinatura, f.assinatura_hash, f.triagem.classe, f.triagem.regra, f.triagem.dica, f.trecho, job?.terminou_em ?? pl.atualizado_em]);
      novas += r.length;
      // Análise híbrida: falha de infra reconhecida por regra só reaproveita (a dica da regra já serve);
      // o resto ganha análise por IA na 1ª vez da assinatura, dentro do teto diário.
      if (r.length && job) {
        const a = await analisarFalha(Number(r[0].id), "auto", { soReaproveitar: f.triagem.classe === "infra" });
        if (a.ok && !a.reaproveitada) log(`  análise por IA: ${a.custo_usd?.toFixed(3)} US$`);
        else if (!a.ok && f.triagem.classe !== "infra") log(`  sem análise: ${a.motivo}`);
      }
    }
  }
  await q(`INSERT INTO atlas.esteira_cursores (provedor, projeto_id, visto_ate, lido_em, erro) VALUES ($1,$2,$3,now(),NULL)
           ON CONFLICT (provedor, projeto_id) DO UPDATE SET visto_ate=EXCLUDED.visto_ate, lido_em=now(), erro=NULL`, [a.provedor, a.projeto_id, visto]);
  if (novas || resolvidas) log(`${a.caminho}: ${novas} falha(s) nova(s), ${resolvidas} resolvida(s)`);
  return { novas, resolvidas };
}

export async function rodada(log: (s: string) => void = console.log) {
  const provs = montarProvedores(doPacote.provedoresCI());
  if (!provs.size) { log("nenhum provedor de CI declarado pelo pacote"); return { projetos: 0, novas: 0, resolvidas: 0, erros: 0 }; }
  await atualizarProjetos(provs, log);
  const alvos = await alvosDaRodada();
  let novas = 0, resolvidas = 0, erros = 0;
  for (const a of alvos) {
    const p = provs.get(a.provedor);
    if (!p?.pipelinesDesde) continue;
    try { const r = await vigiarProjeto(p, a, log); novas += r.novas; resolvidas += r.resolvidas; }
    catch (e: any) {
      erros++;
      await q(`INSERT INTO atlas.esteira_cursores (provedor, projeto_id, visto_ate, lido_em, erro) VALUES ($1,$2,now() - interval '1 day',now(),$3)
               ON CONFLICT (provedor, projeto_id) DO UPDATE SET lido_em=now(), erro=EXCLUDED.erro`, [a.provedor, a.projeto_id, String(e.message).slice(0, 300)]);
      log(`${a.caminho}: ${e.message}`);
    }
  }
  log(`vigia: ${alvos.length} projetos lidos, ${novas} falha(s) nova(s), ${resolvidas} resolvida(s), ${erros} erro(s)`);
  return { projetos: alvos.length, novas, resolvidas, erros };
}

if (import.meta.filename === process.argv[1]) {
  const { migrate } = await import("../../db/migrate.ts");
  await migrate();
  try { await rodada(); } finally { await pool.end(); }
}
