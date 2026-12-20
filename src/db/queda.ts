/**
 * O Postgres sai do ar e volta: um reinício depois de uma atualização do sistema leva poucos segundos. Sem isto,
 * a conexão parada que ele derruba vira um erro sem dono, o processo cai, e os agentes em andamento caem junto.
 */
import type pg from "pg";

/** Só o que garante que a consulta nem começou: conexão recusada, ou banco subindo ou desligando. Repetir é seguro. */
const FORA_DO_AR = new Set(["ECONNREFUSED", "57P03"]);

export async function comBancoDeVolta<T>(consulta: () => Promise<T>, o: { prazoMs?: number; esperaMs?: number } = {}): Promise<T> {
  const fim = Date.now() + (o.prazoMs ?? 30_000);
  while (true) {
    try { return await consulta(); }
    catch (e: any) {
      if (!FORA_DO_AR.has(e?.code) || Date.now() >= fim) throw e;
      await new Promise((r) => setTimeout(r, o.esperaMs ?? 1000));
    }
  }
}

/** O pool descarta sozinho a conexão que caiu e abre outra quando precisar: aqui só se registra. */
export function vigiarConexoes(pool: Pick<pg.Pool, "on">, registrar: (linha: string) => void = console.error): void {
  pool.on("error", (e: any) => registrar(`o Postgres derrubou uma conexão parada (${e?.code ?? e?.message}); o Atlas abre outra quando precisar`));
}
