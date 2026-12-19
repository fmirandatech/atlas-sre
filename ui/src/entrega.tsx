/**
 * O que a missão entregou, em vez de só "concluída":
 * DIAGNÓSTICO ENTREGUE (nada mudou no ambiente), EXECUÇÃO CONCLUÍDA (com o que foi feito e os links),
 * EXECUÇÃO PARCIAL ou FALHOU.
 */
import { chavesEm } from "./chamados.ts";

const ROTULO: Record<string, { texto: string; cor: string }> = {
  diagnostico: { texto: "diagnóstico entregue", cor: "var(--saude)" },
  execucao: { texto: "execução concluída", cor: "var(--ok)" },
  parcial: { texto: "execução parcial", cor: "var(--aguardo)" },
  falhou: { texto: "não concluída", cor: "var(--alerta)" },
};

export function EtiquetaEntrega({ entrega, curta }: { entrega: any; curta?: boolean }) {
  const r = ROTULO[entrega?.tipo];
  if (!r) return null;
  if (curta) return <div className="etiqueta" style={{ ["--cor" as any]: r.cor, marginTop: 4 }} title={entrega.resumo}>{r.texto}</div>;
  return (
    <div className="entrega" style={{ ["--cor" as any]: r.cor }}>
      <div><span className="etiqueta" style={{ ["--cor" as any]: r.cor }}>{r.texto}</span> <span>{entrega.resumo}</span></div>
      {entrega.itens?.length > 0 && <ul>
        {entrega.itens.map((i: any, n: number) => <li key={n} className={i.ok ? "" : "erro"}>{i.texto}{i.url && <> · <a href={i.url} target="_blank" rel="noreferrer">abrir</a></>}</li>)}
      </ul>}
    </div>
  );
}

/** Chave do chamado da missão: o contexto, senão a única chave citada no título ou no pedido. */
export function chamadoDaMissao(m: any): string | null {
  if (m?.contexto_tipo === "chamado" && m.contexto_ref) return m.contexto_ref;
  const chaves = chavesEm(`${m?.titulo ?? ""} ${m?.pedido ?? ""}`);
  return chaves.length === 1 ? chaves[0] : null;
}

/** Pedido da missão de execução a partir de um diagnóstico. */
export function pedidoDeExecucao(m: any, chave: string): string {
  const diag = String(m.resultado ?? "").slice(0, 6000);
  return `Execute a demanda do ${chave} a partir do diagnóstico da missão ${m.id}.

Siga o roteiro do time: confira o estado real, escreva o plano numerado, peça a revisão do cético e execute passo a passo (cada escrita passa pela minha aprovação). O que estiver em aberto no diagnóstico vira pergunta ao requisitante, não suposição.

Diagnóstico da missão ${m.id}:
${diag}`;
}
