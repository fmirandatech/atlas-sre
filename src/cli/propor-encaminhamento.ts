#!/usr/bin/env node
/**
 * Propor um encaminhamento de chamado por fora de uma missão (skills das sessões de agente na pasta do
 * pacote). Fica pendente na tela Encaminhamentos até o operador aprovar; nada muda no sistema de chamados.
 *
 *   ATLAS_PACOTE=<id> node <raiz do Atlas>/src/cli/propor-encaminhamento.ts \
 *     --chave PROJ-123 --time "NOME DO TIME" --motivo "Causa medida." --comentario "Texto curto, 2 a 5 linhas." [--origem "sessão"]
 */
import { parseArgs } from "node:util";
import { pool } from "../db/client.ts";
import { depsDoPacote } from "../core/chamados/deps.ts";
import { propor, PropostaInvalida } from "../core/chamados/encaminhar.ts";

const { values: v } = parseArgs({ options: { chave: { type: "string" }, time: { type: "string" }, motivo: { type: "string" }, comentario: { type: "string" }, origem: { type: "string" } } });
try {
  if (!process.env.ATLAS_PACOTE) throw new PropostaInvalida("defina ATLAS_PACOTE=<id do pacote> (o encaminhamento vai para o banco desse pacote)");
  const d = await depsDoPacote();
  if (!d?.mapa.encaminhar) throw new PropostaInvalida("este pacote não declara encaminhamento (chamados.encaminhar no .atlas/pacote.yaml)");
  const r = await propor(d, { chave: v.chave, time: v.time, motivo: v.motivo, comentario: v.comentario, origem: v.origem ?? "sessão de agente" });
  const { INSTANCIA } = await import("../config.ts");
  console.log(`Encaminhamento ${r.id} proposto: ${r.chave} para ${r.time}. Aguarda a aprovação em http://127.0.0.1:${INSTANCIA?.porta_web ?? 8788}/#encaminhamentos (nada foi alterado no sistema de chamados).`);
  process.exitCode = 0;
} catch (e: any) {
  console.error(e instanceof PropostaInvalida ? `Não propus: ${e.message}` : `Erro: ${e?.message ?? e}`);
  process.exitCode = 1;
} finally { await pool.end(); }
