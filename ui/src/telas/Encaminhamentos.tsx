/**
 * Estação Encaminhamentos: todo encaminhamento de chamado ao time dono passa por aqui.
 * O agente só propõe (causa, time, texto curto). O operador confere, pode trocar o time ou
 * ajustar o texto, e aprova: aí o atlas-core faz a transferência no Jira. O comentário
 * nunca é postado pelo Atlas: fica aqui pronto para copiar.
 */
import { useState } from "react";
import { core, postar, useDados } from "../api.ts";
import { COR, Copiar, Lampada, Painel, desde } from "../pecas.tsx";

const ESTADO: Record<string, { rotulo: string; lampada: string }> = {
  pendente: { rotulo: "aguardando você", lampada: "aguardando" },
  executando: { rotulo: "encaminhando no Jira", lampada: "rodando" },
  erro: { rotulo: "não deu certo", lampada: "crit" },
  encaminhado: { rotulo: "encaminhado", lampada: "ok" },
  recusado: { rotulo: "recusado por você", lampada: "fila" },
};

function Pedido({ e, jira, times, aoMudar }: { e: any; jira: string; times: any[]; aoMudar: () => void }) {
  const [time, setTime] = useState<string>(e.time_id);
  const [comentario, setComentario] = useState<string>(e.comentario);
  const [obs, setObs] = useState("");
  const [recusando, setRecusando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const est = ESTADO[e.status] ?? { rotulo: e.status, lampada: "fila" };

  const aprovar = async () => {
    setOcupado(true); setMsg(null);
    try {
      const r = await postar("core", `/encaminhamentos/${e.id}/aprovar`, { time, comentario });
      setMsg(r.status === "encaminhado" ? `Encaminhado: ${r.passos.join("; ")}. O comentário foi junto.` : `Não deu certo: ${r.erro}`);
    } catch (err: any) { setMsg(err.message); }
    setOcupado(false); aoMudar();
  };
  const recusar = async () => {
    setOcupado(true); setMsg(null);
    try { await postar("core", `/encaminhamentos/${e.id}/recusar`, { observacao: obs }); } catch (err: any) { setMsg(err.message); }
    setOcupado(false); aoMudar();
  };

  return (
    <Painel titulo={`${e.chave}${e.host ? ` · ${e.host}` : ""}`} cor={e.status === "erro" ? COR.alerta : COR.comms} classe="c12"
      acoes={<a className="pilula contorno" href={`${jira}/browse/${e.chave}`} target="_blank" rel="noreferrer">abrir no Jira</a>}>
      <div className="fraco pequeno" style={{ marginBottom: 6 }}>
        <Lampada estado={est.lampada} titulo={est.rotulo} /> {est.rotulo} · proposto {desde(e.criado_em)} por {e.origem ?? "agente"}
      </div>
      <div className="titulo" style={{ marginBottom: 8 }}>{e.resumo}</div>
      <div className="grade" style={{ gap: 12 }}>
        <div className="c6">
          <label className="campo">Por que encaminhar (causa medida)</label>
          <p style={{ whiteSpace: "pre-wrap", margin: "4px 0 10px" }}>{e.motivo}</p>
          <label className="campo">
            De {e.time_atual ?? "sem time"} para
            <select value={time} onChange={(x) => setTime(x.target.value)} disabled={ocupado}>
              {times.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
            </select>
          </label>
        </div>
        <div className="c6">
          <label className="campo">
            Comentário (vai junto da transferência)
            <textarea rows={5} value={comentario} onChange={(x) => setComentario(x.target.value)} disabled={ocupado} />
          </label>
          <div style={{ marginTop: 6 }}><Copiar texto={comentario} rotulo="copiar comentário" /></div>
        </div>
      </div>
      {e.status === "erro" && e.resultado?.erro && <div className="aviso erro" style={{ marginTop: 10 }}>Última tentativa: {e.resultado.erro}{e.resultado.passos?.length ? ` (já feito: ${e.resultado.passos.join("; ")})` : ""}</div>}
      {msg && <div className="aviso" style={{ marginTop: 10 }}>{msg}</div>}
      <div className="fraco pequeno" style={{ margin: "10px 0 6px" }}>
        Aprovar faz no Jira: entra em atendimento se preciso, transição "Transferir chamado" para o time escolhido (o chamado vai para PENDENTE e fica sem responsável) com o comentário acima (o Jira não transfere sem ele; sai com a sua conta, @Nome vira menção) e label devops-encaminhado.
      </div>
      {recusando ? (
        <div className="encaminhar-recusa">
          <input placeholder="por que recusou (opcional, ajuda o agente da próxima vez)" value={obs} onChange={(x) => setObs(x.target.value)} />
          <button className="pilula" style={{ ["--cor" as any]: COR.alerta }} disabled={ocupado} onClick={recusar}>confirmar recusa</button>
          <button className="pilula contorno" disabled={ocupado} onClick={() => setRecusando(false)}>voltar</button>
        </div>
      ) : (
        <div className="encaminhar-botoes">
          <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={ocupado || e.status === "executando"} onClick={aprovar}>
            {ocupado ? "encaminhando…" : e.status === "erro" ? "tentar de novo" : "aprovar e encaminhar"}
          </button>
          <button className="pilula contorno" style={{ ["--cor" as any]: COR.alerta }} disabled={ocupado} onClick={() => setRecusando(true)}>recusar</button>
        </div>
      )}
    </Painel>
  );
}

export function Encaminhamentos() {
  const d = useDados(() => core("/encaminhamentos"), 10000);
  const t = useDados(() => core("/encaminhamentos/times"), 0);
  const abertos: any[] = d.dados?.abertos ?? [];
  const historico: any[] = d.dados?.historico ?? [];
  const jira: string = d.dados?.jira ?? "";
  return (
    <div className="grade">
      <Painel titulo="Encaminhamentos aguardando você" cor={COR.comms} classe="c12">
        <div className="fraco">
          Nenhum agente encaminha chamado sozinho. Ele propõe aqui com a causa e o texto curto; só depois da sua aprovação o Atlas transfere no Jira.
          Agentes também só atuam em chamado que está em seu nome.
        </div>
        {d.erro && <div className="aviso erro">{d.erro}</div>}
        {!abertos.length && !d.erro && <div className="vazio">Nada aguardando.</div>}
      </Painel>
      {abertos.map((e) => <Pedido key={`${e.id}-${e.status}`} e={e} jira={jira} times={t.dados ?? []} aoMudar={d.recarregar} />)}
      <Painel titulo="Histórico" cor={COR.frota} classe="c12">
        {historico.length ? historico.map((e) => (
          <div key={e.id} className="linha-lista">
            <Lampada estado={ESTADO[e.status]?.lampada ?? "fila"} titulo={ESTADO[e.status]?.rotulo ?? e.status} rotulo />
            <div className="meio">
              <div className="titulo"><a href={`${jira}/browse/${e.chave}`} target="_blank" rel="noreferrer">{e.chave}</a> · {e.status === "encaminhado" ? `encaminhado para ${e.time_nome}` : `recusado (era para ${e.time_nome})`}</div>
              <div className="fraco pequeno">{e.resumo} · {desde(e.decidido_em)}{e.observacao ? ` · ${e.observacao}` : ""}</div>
              {e.status === "encaminhado" && <details><summary className="fraco pequeno">comentário</summary><p style={{ whiteSpace: "pre-wrap" }}>{e.comentario}</p><Copiar texto={e.comentario} rotulo="copiar comentário" /></details>}
            </div>
          </div>
        )) : <div className="vazio">Nenhum encaminhamento decidido ainda.</div>}
      </Painel>
    </div>
  );
}
