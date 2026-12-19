/** As dependências reais das rotas de chamados nesta instância (mapa do pacote, MCP, banco, ganchos). */
import type { DepsRotas } from "./rotas.ts";
import { lerMapaChamados } from "./mapeamento.ts";

export async function depsDoPacote(): Promise<DepsRotas | null> {
  const { pastaDaMissao } = await import("../motores/ambiente.ts");
  const pasta = pastaDaMissao();
  const mapa = lerMapaChamados(pasta);
  if (!mapa) return null;
  const { integracoesDoPacote } = await import("../integracoes-nucleo.ts");
  const { q } = await import("../../db/client.ts");
  const { atlasConfig } = await import("../configuracao.ts");
  const { doPacote } = await import("../pacote.ts");
  const integ = await integracoesDoPacote();
  return {
    mapa, pasta, q: q as any, chamar: (r, a) => integ.chamar(r, a), operador: atlasConfig.operador, tetoUsd: atlasConfig.missoes.teto_usd,
    followups: async (chaves) => new Map((await q<any>(
      `SELECT DISTINCT ON (contexto_ref) contexto_ref, id, estado, coalesce(terminada_em, criada_em) AS quando, left(resultado, 400) AS resultado
         FROM atlas.missoes WHERE contexto_tipo='chamado' AND contexto_ref = ANY($1) ORDER BY contexto_ref, id DESC`, [chaves])).map((r) => [r.contexto_ref, r])),
    extras: await extrasDoNucleo(),
  };
}

/** Os registros no diário em Markdown do pacote (núcleo) e o extra das frentes, que ainda vem do pacote. */
export async function extrasDoNucleo() {
  const { diarioDoPacote, registrarEvento, notaDoChamado } = await import("../diario/gravar.ts");
  const { doPacote } = await import("../pacote.ts");
  const dia = await diarioDoPacote();
  return {
    frentes: (await temFrentes()) ? frentesDoNucleo : doPacote.chamadosExtras?.frentes,
    ...(dia ? {
      nota: async (chave: string) => notaDoChamado(dia.mapa, chave),
      aoComentar: (chave: string, texto: string, url: string) => registrarEvento(dia.mapa, dia.url, chave, { tipo: "comentario", texto, url }),
      aoEncaminhar: (chave: string, time: string, motivo: string, host: string | null, comentario: string, url: string) => {
        registrarEvento(dia.mapa, dia.url, chave, { tipo: "encaminhado", time, motivo }, host);
        registrarEvento(dia.mapa, dia.url, chave, { tipo: "comentario", texto: comentario, url });
      },
      aoAbrirChamado: (chamado: string, alerta: string, link: string, alvo: string | null) =>
        registrarEvento(dia.mapa, dia.url, chamado, { tipo: "chamado-aberto", alerta, link }, alvo),
    } : {}),
  };
}

async function temFrentes(): Promise<boolean> {
  const { pastaDaMissao } = await import("../motores/ambiente.ts");
  const { lerMapaFrentes } = await import("../briefing/mapa.ts");
  try { return !!lerMapaFrentes(pastaDaMissao()); } catch { return false; }
}

/** Próximo passo e prioridade da última síntese das frentes, por chave (núcleo). */
export async function frentesDoNucleo(chaves: string[]) {
  const { q } = await import("../../db/client.ts");
  const [run] = await q<any>(`SELECT sintese FROM atlas.frentes_runs WHERE status IN ('ok','parcial') AND sintese IS NOT NULL ORDER BY id DESC LIMIT 1`);
  const out = new Map<string, { frente: { proximo_passo: string | null; prioridade: string | null } }>();
  for (const s of run?.sintese?.frentes ?? []) if (chaves.includes(s.id)) out.set(s.id, { frente: { proximo_passo: s.proximo_passo ?? null, prioridade: s.prioridade ?? null } });
  return out;
}
