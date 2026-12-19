/** Frota: estações (serviços contínuos) com controles, e os agentes despacháveis. */
import { useState } from "react";
import { core, postar, web, useDados } from "../api.ts";
import { Painel, Lampada, COR, desde, Segmentos, EtiquetaAmbiente, type Ambiente } from "../pecas.tsx";
import { t } from "../vocabulario.ts";

export function Frota() {
  const est = useDados(() => core("/estacoes"), 15000);
  const ag = useDados(() => core("/agentes"), 0);
  const inf = useDados(() => web("/api/infra").catch(() => null), 120000);
  const clusters: any[] = [...(inf.dados?.clusters ?? [])].sort((a, b) =>
    (a.cobertura === "completa" ? 1 : 0) - (b.cobertura === "completa" ? 1 : 0) || String(a.cluster).localeCompare(String(b.cluster)));
  const semNada = clusters.filter((c) => !c.com_telemetria).length;
  const [log, setLog] = useState<{ id: string; texto: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const agir = async (id: string, acao: string) => {
    try { const r = await postar("core", `/estacoes/${id}/${acao}`); setMsg(r.mensagem); est.recarregar(); }
    catch (e: any) { setMsg(e.message); }
  };
  const verLog = async (id: string) => setLog({ id, texto: (await core(`/estacoes/${id}/log`)).log });

  return (
    <div className="grade">
      <Painel titulo={t("frota.servicos.titulo")} cor={COR.frota} classe="c7">
        {msg && <div className="aviso">{msg}</div>}
        {(est.dados ?? []).map((e: any) => (
          <div key={e.id} className="linha-lista frota-estacao">
            <Lampada estado={e.estado === "no ar" ? "ok" : e.estado} titulo={e.estado} />
            <div className="meio">
              <div className="titulo">{e.nome} <span className="etiqueta" style={{ marginLeft: 6 }}>{e.estado}</span></div>
              <div className="fraco pequeno">{e.funcao}</div>
              <div className="fraco pequeno dado">última {desde(e.ultima_inicio)} · próxima {e.estado === "pausada" ? "pausada" : desde(e.proxima)}</div>
            </div>
            <div className="frota-acoes">
              <button className="pilula" style={{ ["--cor" as any]: COR.frota }} onClick={() => agir(e.id, "disparar")} disabled={e.estado === "rodando"}>disparar</button>
              {e.estado === "pausada"
                ? <button className="pilula contorno" onClick={() => agir(e.id, "retomar")}>retomar</button>
                : <button className="pilula contorno" onClick={() => agir(e.id, "pausar")}>pausar</button>}
              <button className="pilula contorno" onClick={() => verLog(e.id)}>log</button>
            </div>
          </div>
        ))}
        {est.erro && <div className="aviso erro">{est.erro}</div>}
      </Painel>

      <Painel titulo={log ? `Log · ${log.id}` : "Log"} cor={COR.frota} classe="c5" acoes={log && <button className="pilula contorno" onClick={() => verLog(log.id)}>atualizar</button>}>
        {log ? <pre className="cmd" style={{ maxHeight: 420, overflow: "auto" }}>{log.texto}</pre> : <div className="vazio">{t("frota.log.vazio")}</div>}
      </Painel>

      {clusters.length > 0 && <Painel titulo={`Telemetria por cluster · ${clusters.length - semNada} de ${clusters.length} medidos`} cor={COR.saude} classe="c12">
        <div className="fraco pequeno" style={{ marginBottom: 6 }}>Hosts com série no Prometheus sobre o total do inventário. Cluster sem telemetria não gera alerta de host no Atlas: só o Grafana ou o Zabbix avisam.</div>
        <div className="frota-cobertura">
          {clusters.map((c) => {
            const frac = c.total ? c.com_telemetria / c.total : 0;
            return (
              <div key={c.cluster} className="selo-cobertura" style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0" }} title={c.motivo ?? (c.cobertura === "completa" ? "todos os hosts com telemetria" : "parte dos hosts sem telemetria")}>
                <Lampada estado={c.cobertura === "completa" ? "ok" : c.com_telemetria ? "atencao" : "crit"} />
                <span className="dado frota-cluster">{c.cluster}</span>
                <EtiquetaAmbiente amb={(c.ambiente as Ambiente) ?? null} />
                <span style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
                  <Segmentos valor={frac} total={8} cor={c.cobertura === "completa" ? "var(--saude)" : c.com_telemetria ? "var(--aguardo)" : COR.alerta} />
                  <span className="fraco">{c.com_telemetria}/{c.total}</span>
                </span>
              </div>
            );
          })}
        </div>
      </Painel>}

      <Painel titulo={t("frota.agentes.titulo")} cor={COR.missao} classe="c12">
        <div className="frota-agentes">
          {(ag.dados?.agentes ?? []).map((a: any) => (
            <div key={a.id} className="cartao" style={{ ["--cor" as any]: a.tipo === "time" ? COR.missao : a.tipo === "geral" ? COR.frota : COR.saude, cursor: "default" }}>
              <div style={{ display: "flex", gap: 6, alignItems: "baseline" }}><b>{a.nome}</b><span className="etiqueta">{a.tipo === "geral" ? "geral" : a.tipo === "time" ? "time" : "papel"}</span><span className="etiqueta">perfil {a.perfil}</span></div>
              <div className="fraco pequeno" style={{ marginTop: 4 }}>{a.descricao.slice(0, 220)}</div>
              {a.subagentes?.length > 0 && <div className="pequeno" style={{ marginTop: 4 }}>time: {a.subagentes.join(", ")}</div>}
              {a.nativasIgnoradas?.length > 0 && <div className="fraco pequeno" style={{ marginTop: 4 }} title="Nas missões, ação no ambiente só pelo Atlas, com portão">ferramentas nativas desligadas: {a.nativasIgnoradas.join(", ")}</div>}
            </div>
          ))}
        </div>
        {ag.dados?.motores && <div className="fraco pequeno" style={{ marginTop: 8 }}>Motores: {ag.dados.motores.map((m: any) => m.nome).join(" · ")}</div>}
      </Painel>
    </div>
  );
}
