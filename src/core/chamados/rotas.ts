/**
 * Rotas de chamados do núcleo (eram do pacote legado), no mesmo caminho e formato de antes:
 *   GET  /chamados/meus[?atualizar=1]   chamados em nome do operador, com a missão de follow-up pronta
 *   POST /chamados/:chave/comentar      {texto, missao_id?}  posta o comentário que o operador aprovou
 *   GET  /chamados/postado/:missao      o comentário já postado pela missão
 * Sem `chamados:` no .atlas/pacote.yaml, respondem 404.
 */
import type { RotaCore } from "../pacote.ts";
import { ComentarioInvalido, postarComentario, postadoDaMissao, type DepsComentar } from "./comentar.ts";
import { contextoChamado, pedidoFollowup } from "./contexto.ts";
import { chamadosMeus, type DepsChamados } from "./lista.ts";
import { executar, lerTimes, PropostaInvalida, recusar, type DepsEncaminhar } from "./encaminhar.ts";

export interface DepsRotas extends DepsComentar, Omit<DepsChamados, "extras"> {
  pasta: string; operador: string; tetoUsd: number;
  extras?: DepsComentar["extras"] & DepsEncaminhar["extras"] & { frentes?: DepsChamados["extras"] };
}

const SEM_ENC = { status: 404, corpo: { erro: "este pacote não declara encaminhamento (chamados.encaminhar no .atlas/pacote.yaml)" } };
const idValido = (x: string) => { const n = Number(x); return Number.isInteger(n) && n > 0 ? n : null; };
async function seguro(f: () => Promise<{ status: number; corpo: unknown }>) {
  try { return await f(); } catch (e: any) { if (e instanceof PropostaInvalida) return { status: 400, corpo: { erro: e.message } }; throw e; }
}
const SEM = { status: 404, corpo: { erro: "este pacote não declara chamados (bloco chamados: no .atlas/pacote.yaml)" } };

export function missaoDeFollowup(d: DepsRotas, c: { key: string; titulo: string }) {
  return {
    titulo: `Follow-up ${c.key}: ${c.titulo}`.slice(0, 140),
    pedido: pedidoFollowup(d.mapa, d.pasta, c.key, c.titulo, d.operador),
    contexto_tipo: "chamado", contexto_ref: c.key, origem: "followup", autonomia: "leitura",
  };
}

export function rotasChamados(deps: () => Promise<DepsRotas | null>): Record<string, RotaCore> {
  return {
    "GET /chamados/meus": async (url) => {
      const d = await deps();
      if (!d) return SEM;
      try {
        const lista = await chamadosMeus({ ...d, extras: d.extras?.frentes }, url.searchParams.get("atualizar") === "1");
        return { status: 200, corpo: { teto_usd: d.tetoUsd, chamados: lista.map((c) => ({ ...c, missao: missaoDeFollowup(d, c) })) } };
      } catch (e: any) { return { status: 502, corpo: { erro: `o MCP de chamados não respondeu: ${String(e?.message ?? e).slice(0, 300)}` } }; }
    },
    "POST /chamados/:chave/comentar": async (_u, b, p) => {
      const d = await deps();
      if (!d) return SEM;
      const missao = b?.missao_id === undefined || b?.missao_id === null || b?.missao_id === "" ? null : Number(b.missao_id);
      if (missao !== null && !(Number.isInteger(missao) && missao > 0)) return { status: 400, corpo: { erro: "missao_id inválido" } };
      try { return { status: 200, corpo: await postarComentario(d, p.chave, String(b?.texto ?? ""), missao) }; }
      catch (e: any) { if (e instanceof ComentarioInvalido) return { status: 400, corpo: { erro: e.message } }; throw e; }
    },
    "GET /encaminhamentos": async () => {
      const d = await deps();
      if (!d?.mapa.encaminhar) return SEM_ENC;
      return { status: 200, corpo: {
        jira: d.mapa.api?.base ?? null,
        abertos: await d.q(`SELECT * FROM atlas.encaminhamentos WHERE status IN ('pendente','executando','erro') ORDER BY id`),
        historico: await d.q(`SELECT * FROM atlas.encaminhamentos WHERE status IN ('encaminhado','recusado') ORDER BY decidido_em DESC NULLS LAST LIMIT 40`),
      } };
    },
    "GET /encaminhamentos/times": async () => {
      const d = await deps();
      if (!d?.mapa.encaminhar) return SEM_ENC;
      return { status: 200, corpo: lerTimes(d.mapa, d.pasta).destinos };
    },
    "POST /encaminhamentos/:id/aprovar": async (_u, b, p) => {
      const d = await deps();
      if (!d?.mapa.encaminhar) return SEM_ENC;
      const id = idValido(p.id);
      if (!id) return { status: 400, corpo: { erro: "encaminhamento inválido" } };
      return seguro(async () => ({ status: 200, corpo: await executar(d, id, { time: b?.time ? String(b.time) : undefined, comentario: b?.comentario ? String(b.comentario) : undefined }) }));
    },
    "POST /encaminhamentos/:id/recusar": async (_u, b, p) => {
      const d = await deps();
      if (!d?.mapa.encaminhar) return SEM_ENC;
      const id = idValido(p.id);
      if (!id) return { status: 400, corpo: { erro: "encaminhamento inválido" } };
      return seguro(async () => ({ status: 200, corpo: await recusar(d, id, String(b?.observacao ?? "")) }));
    },
    "GET /chamados/postado/:missao": async (_u, _b, p) => {
      const d = await deps();
      if (!d) return SEM;
      const n = Number(p.missao);
      if (!(Number.isInteger(n) && n > 0)) return { status: 400, corpo: { erro: "missão inválida" } };
      return { status: 200, corpo: await postadoDaMissao(d, n) };
    },
  };
}

/** Contexto "chamado" de uma missão, pelo núcleo; null se o pacote não declara chamados. */
export async function contextoDoNucleo(deps: () => Promise<DepsRotas | null>, ref: string) {
  const d = await deps();
  return d ? contextoChamado(d, ref) : null;
}
