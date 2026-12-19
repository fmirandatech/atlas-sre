/**
 * Trilha do pacote (plano 6B): tudo o que os agentes fizeram nos últimos dias, com filtros e exportação.
 * Cada pacote tem a sua (isolamento): aqui só aparece o que rodou neste pacote.
 */
import { useState } from "react";
import { core, useDados, CORE } from "../api.ts";
import { Painel, COR } from "../pecas.tsx";
import { TrilhaLista, ROTULO_TRILHA } from "../TrilhaLista.tsx";

export function Trilha() {
  const [dias, setDias] = useState("7");
  const [tipo, setTipo] = useState("");
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const params = new URLSearchParams({ dias, ...(tipo ? { tipo } : {}), ...(buscaAplicada ? { busca: buscaAplicada } : {}) });
  const t = useDados<any>(() => core(`/trilha?${params}`), 30000, [params.toString()]);
  const itens: any[] = t.dados?.trilha ?? [];
  const conta = (x: string) => itens.filter((i) => i.tipo === x).length;
  return (
    <div className="grade">
      <Painel titulo="Trilha: o que os agentes fizeram" cor={COR.comms} classe="c12">
        <p className="pequeno">Comandos com o resultado, edições com a diferença, leituras, buscas, ferramentas e cada permissão pedida com quem respondeu. Só deste pacote.</p>
        <div className="trilha-filtros">
          <select className="trilha-periodo" value={dias} onChange={(e) => setDias(e.target.value)} aria-label="período">
            {[["1", "último dia"], ["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]].map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
          <select className="trilha-tipo-filtro" value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="tipo">
            <option value="">tudo</option>
            {Object.entries(ROTULO_TRILHA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <form onSubmit={(e) => { e.preventDefault(); setBuscaAplicada(busca); }} style={{ display: "contents" }}>
            <input className="trilha-busca" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="buscar (comando, arquivo, resultado)" aria-label="buscar" />
          </form>
          <a className="pilula" href={`${CORE}/trilha?${params}&formato=csv`} download>exportar CSV</a>
          <a className="pilula" href={`${CORE}/trilha?${params}&formato=json`} download>exportar JSON</a>
        </div>
        <p className="pequeno fraco">{itens.length} ações · {conta("comando")} comandos · {conta("edicao")} edições · {conta("permissao")} permissões{itens.length >= 2000 ? " · mostrando as 2000 mais recentes" : ""}</p>
        {t.erro ? <p className="pequeno">{String(t.erro)}</p> : <TrilhaLista itens={itens} comMissao />}
      </Painel>
    </div>
  );
}
