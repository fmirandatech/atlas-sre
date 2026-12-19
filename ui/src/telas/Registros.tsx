/** Registros: briefing do dia, histórico de execuções e custo. */
import { web, core, useDados } from "../api.ts";
import { Painel, Md, Tabela, COR } from "../pecas.tsx";

export function Registros() {
  const hoje = useDados(() => web("/api/hoje"), 0);
  const hist = useDados(() => web("/api/historico"), 0);
  const mis = useDados(() => core("/missoes"), 0);
  const custoMissoes = (mis.dados ?? []).reduce((s: number, m: any) => s + Number(m.custo_usd ?? 0), 0);
  return (
    <div className="grade">
      <Painel titulo={`Briefing ${hoje.dados?.snapshot?.ref_date ?? ""}`} cor={COR.comms} classe="c8">
        {hoje.dados?.report?.resumo && <div style={{ marginBottom: 8 }}><b>{hoje.dados.report.resumo}</b></div>}
        {hoje.dados?.report?.markdown ? <Md texto={hoje.dados.report.markdown} /> : <div className="vazio">Sem briefing hoje.</div>}
      </Painel>
      <div className="c4 inteira-no-tab" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Painel titulo="Custo" cor={COR.comms}>
          <div className="dado">missões (últimas 100): US$ {custoMissoes.toFixed(2)}</div>
          <div className="fraco pequeno">custo é só acompanhamento; cada missão tem uma trava de teto.</div>
        </Painel>
        <Painel titulo="Histórico do briefing" cor={COR.comms}>
          <Tabela rotulo="Histórico do briefing"><tbody>
            {(hist.dados ?? []).slice(0, 20).map((h: any) => <tr key={h.id}><td className="dado">{h.ref_date}</td><td>{h.kind === "weekly" ? "semana" : "dia"}</td><td>{h.status}</td><td className="dado">{h.cost_usd ? `US$ ${Number(h.cost_usd).toFixed(2)}` : "-"}</td></tr>)}
          </tbody></Tabela>
        </Painel>
      </div>
    </div>
  );
}
