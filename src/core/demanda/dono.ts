/** Regra do dono (17/11): ação de demanda numa missão de chamado só se o chamado estiver em nome do operador. */
import type { ContextoAcao } from "../pacote.ts";

export async function conferirDonoDoChamado(ctx: ContextoAcao): Promise<string> {
  if (ctx.contextoTipo !== "chamado" || !ctx.contextoRef) return " (missão sem chamado vinculado)";
  const { depsDoPacote } = await import("../chamados/deps.ts");
  const d = await depsDoPacote();
  if (!d) throw new Error("a missão é de um chamado, mas o pacote não declara chamados: não consigo conferir o dono");
  const { jsonDaFerramenta, preencher, valorEm } = await import("../chamados/mapeamento.ts");
  const { quemSou } = await import("../chamados/lista.ts");
  const r = await d.chamar(d.mapa.ler.ferramenta, preencher(d.mapa.ler.argumentos, { chave: ctx.contextoRef }), { exige: "leitura" });
  const cru = jsonDaFerramenta(r.texto);
  const dono = String(valorEm(cru, d.mapa.ler.campos.responsavel_id) ?? "");
  const eu = await quemSou(d);
  if (!dono || dono !== eu.id) throw new Error(`o ${ctx.contextoRef} não está em seu nome (responsável: ${String(valorEm(cru, d.mapa.ler.campos.responsavel) ?? "ninguém")}); nada será feito`);
  return ` (${ctx.contextoRef})`;
}
