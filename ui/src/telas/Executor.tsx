/** Executor: o que o Atlas faria fora de produção (sombra) e a sua avaliação. */
import { useState } from "react";
import { web, useDados, daWeb } from "../api.ts";
import { Painel, Tabela, COR, desde, Segmentos } from "../pecas.tsx";

export function Executor() {
  const d = useDados(() => web("/api/acoes"), 60000);
  const [obs, setObs] = useState<Record<string, string>>({});
  const avaliar = async (id: number, v: "concordo" | "discordo") => {
    await fetch(daWeb(`/api/acoes/${id}/avaliar?avaliacao=${v}&obs=${encodeURIComponent(obs[id] ?? "")}`, { method: "POST" }));
    d.recarregar();
  };
  const nome = (id: string) => d.dados?.nomes?.[id] ?? id;
  return (
    <div className="grade leitura">
      <Painel titulo="Placar" cor={COR.saude} classe="c12">
        <div className="pequeno" style={{ marginBottom: 8 }}>
          {d.dados?.modo === "real" ? `Modo real para: ${(d.dados.liberadas ?? []).map(nome).join(", ")}.`
            : "Modo sombra: o Atlas não executa nada. Uma ação pode ser liberada com 90% de concordância, 10 avaliações e 14 dias (decisão sua)."}
        </div>
        <Tabela rotulo="Placar das ações"><thead><tr><th>Ação</th><th>Propostas</th><th>Avaliadas</th><th>Concordância</th></tr></thead><tbody>
          {(d.dados?.placar ?? []).map((p: any) => {
            const taxa = p.avaliadas ? p.concordo / p.avaliadas : null;
            return <tr key={p.acao}><td>{nome(p.acao)}</td><td className="dado">{p.propostas}</td><td className="dado">{p.avaliadas} / 10</td>
              <td style={{ minWidth: 140 }}>{taxa === null ? "-" : `${Math.round(taxa * 100)}%`}<Segmentos valor={taxa ?? 0} cor={COR.saude} /></td></tr>;
          })}
        </tbody></Tabela>
      </Painel>
      <Painel titulo="Propostas" cor={COR.saude} classe="c12">
        {(d.dados?.acoes ?? []).map((a: any) => (
          <div key={a.id} className="linha-lista" style={{ flexDirection: "column", alignItems: "stretch", opacity: a.avaliacao ? 0.7 : 1 }}>
            <div><b>{a.titulo}</b> <span className="fraco pequeno">{desde(a.criado_em)}{a.finding_status === "resolvido" ? " · o problema já se resolveu" : ""}</span></div>
            {a.finding_titulo && <div className="fraco pequeno">por causa de: {a.finding_titulo}</div>}
            {a.comandos?.comando && <pre className="cmd">{`# onde: ${a.host ?? "-"}\n# ação\n${a.comandos.comando}\n# desfazer\n${a.comandos.desfazer}`}</pre>}
            {a.status === "proposta" && (a.avaliacao
              ? <div className="pequeno">Sua avaliação: {a.avaliacao === "concordo" ? "faria isso" : "não faria"}{a.avaliacao_obs ? ` (${a.avaliacao_obs})` : ""}</div>
              : <div className="executor-avaliar">
                  <button className="pilula" style={{ ["--cor" as any]: "var(--ok)" }} onClick={() => avaliar(a.id, "concordo")}>faria isso</button>
                  <button className="pilula" style={{ ["--cor" as any]: COR.alerta }} onClick={() => avaliar(a.id, "discordo")}>não faria</button>
                  <input placeholder="por quê? (opcional)" value={obs[a.id] ?? ""} onChange={(e) => setObs({ ...obs, [a.id]: e.target.value })} aria-label="observação" />
                </div>)}
          </div>
        ))}
      </Painel>
    </div>
  );
}
