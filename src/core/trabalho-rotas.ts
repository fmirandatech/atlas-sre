/**
 * Rotas das cópias de trabalho (plano 10): a lista (com o MR de cada branch e a limpeza automática)
 * e o descarte. O MR vem do gh ou do glab do pacote, como os painéis do repositório (9B).
 */
import { q } from "../db/client.ts";
import { INSTANCIA } from "../config.ts";
import type { RotaCore } from "./pacote.ts";
import { pastaDaMissao, ambienteDaIA } from "./motores/ambiente.ts";
import { provedorDaPasta, rodarCli } from "./repo/provedor.ts";
import { dirTrabalho, listarCopias, estadoDaCopia, descartarCopia, mrDoRamo, deveLimpar, MudancaPendente, type MrDoRamo } from "./trabalho.ts";

const ok = (corpo: unknown, status = 200) => ({ status, corpo });

export function rotasTrabalho(): Record<string, RotaCore> {
  const dir = () => dirTrabalho(INSTANCIA?.id ?? "local");
  const cache = new Map<string, { em: number; mr: MrDoRamo | null }>();

  /** O MR do branch (cache de 2 min). Sem remoto conhecido, sem CLI ou sem login: null. */
  async function mrDe(ramo: string, pasta: string): Promise<MrDoRamo | null> {
    const c = cache.get(ramo);
    if (c && Date.now() - c.em < 120000) return c.mr;
    const r = provedorDaPasta(pasta);
    let mr: MrDoRamo | null = null;
    if (r) {
      try {
        const args = r.provedor === "github" ? ["pr", "list", "--head", ramo, "--state", "all", "--json", "number,url,state"] : ["mr", "list", "--source-branch", ramo, "--all", "-F", "json"];
        mr = mrDoRamo(r.provedor, await rodarCli(r.provedor, args, pasta, ambienteDaIA(pasta, {})));
      } catch { mr = null; }
    }
    cache.set(ramo, { em: Date.now(), mr });
    return mr;
  }

  return {
    "GET /trabalho": async () => {
      const pasta = pastaDaMissao();
      const copias = await listarCopias(pasta, dir());
      const itens: any[] = [];
      for (const c of copias) {
        const [m] = await q<any>(`SELECT id, titulo, agente, estado, criada_em FROM atlas.missoes WHERE id=$1`, [c.missao]).catch(() => []);
        const { pendente, naoPublicados } = await estadoDaCopia(c.copia, undefined, c.ramo);
        const mr = c.ramo ? await mrDe(c.ramo, pasta) : null;
        const emAndamento = !m || ["fila", "rodando", "aguardando"].includes(m.estado);
        if (deveLimpar(mr, { pendente, naoPublicados, emAndamento })) {
          await descartarCopia(pasta, c.copia, c.ramo, false).catch(() => {});
          await q(`UPDATE atlas.missoes SET pasta_trabalho=NULL WHERE id=$1`, [c.missao]).catch(() => {});
          continue;
        }
        const criada = m?.criada_em ? new Date(m.criada_em) : null;
        itens.push({ missao: c.missao, titulo: m?.titulo ?? null, agente: m?.agente ?? null, estado: m?.estado ?? null, copia: c.copia, ramo: c.ramo, pendente, nao_publicados: naoPublicados, mr,
          idade_dias: criada ? Math.floor((Date.now() - criada.getTime()) / 86400000) : null });
      }
      return ok({ copias: itens });
    },
    "POST /missoes/:id/trabalho/descartar": async (_u, b, p) => {
      const [m] = await q<any>(`SELECT id, pasta_trabalho, ramo, estado FROM atlas.missoes WHERE id=$1`, [Number(p.id)]);
      if (!m?.pasta_trabalho) return ok({ erro: "esta missão não tem cópia de trabalho" }, 404);
      if (["fila", "rodando", "aguardando"].includes(m.estado)) return ok({ erro: "a missão ainda está em andamento; interrompa antes de descartar a cópia" }, 409);
      try { await descartarCopia(pastaDaMissao(), m.pasta_trabalho, m.ramo, b?.forcar === true); }
      catch (e: any) { return e instanceof MudancaPendente ? ok({ erro: e.message, pendente: true }, 409) : ok({ erro: String(e?.message ?? e).slice(0, 300) }, 400); }
      await q(`UPDATE atlas.missoes SET pasta_trabalho=NULL WHERE id=$1`, [m.id]);
      return ok({ ok: true, ramo_remoto: m.ramo });
    },
  };
}
