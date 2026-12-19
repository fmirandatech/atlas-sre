/**
 * Iniciativas da tripulação na Ponte: o agente que combina com o trabalho sugere uma missão (pipeline
 * que quebrou, alerta grave sem chamado). "Despachar" cria a missão só de leitura; "agora não" esconde
 * por 24 h. Nada roda sem o clique.
 */
import { useState } from "react";
import { core, postar, useDados } from "./api.ts";
import { Painel, COR, useSecaoVazia } from "./pecas.tsx";
import { avatarDe } from "./Tripulacao.tsx";
import { t as vt } from "./vocabulario.ts";

export function Iniciativas() {
  const d = useDados<any>(() => core("/iniciativas"), 60000);
  const t = useDados<any>(() => core("/tripulacao"), 0);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState("");
  const lista: any[] = d.dados?.iniciativas ?? [];
  useSecaoVazia(!lista.length);
  if (!lista.length) return null;
  const despachar = async (i: any) => {
    setOcupado(i.chave); setErro("");
    try {
      const r = await postar("core", "/missoes", { pedido: i.pedido, agente: i.agente, autonomia: "leitura", contexto_tipo: i.contexto_tipo, contexto_ref: i.contexto_ref, titulo: i.titulo, origem: "iniciativa" });
      location.hash = `missao-${r.id}`;
    } catch (e: any) { setErro(e.message); } finally { setOcupado(null); }
  };
  const dispensar = async (i: any) => { setOcupado(i.chave); try { await postar("core", "/iniciativas/dispensar", { chave: i.chave }); d.recarregar(); } finally { setOcupado(null); } };
  return (
    <Painel titulo={vt("paineis.iniciativas.nome")} cor={COR.missao} classe="c12">
      {erro && <p className="pequeno">{erro}</p>}
      <div className="iniciativas">
        {lista.map((i) => (
          <div key={i.chave} className="iniciativa">
            <img src={avatarDe((t.dados?.tripulacao ?? []).find((m: any) => m.id === i.agente) ?? { nome: i.agente_nome }, i.agente)} alt="" width={40} height={40} />
            <div>
              <div><b>{i.agente_nome}</b> quer investigar: {i.titulo}</div>
              <div className="pequeno fraco">{i.motivo} · a missão começa só lendo; qualquer mudança passa pela sua aprovação</div>
            </div>
            <button className="pilula" style={{ ["--cor" as any]: "var(--missao)" }} disabled={ocupado === i.chave} onClick={() => void despachar(i)}>{vt("iniciativas.despachar")}</button>
            <button className="pilula contorno" disabled={ocupado === i.chave} onClick={() => void dispensar(i)} title="esconde por 24 horas">agora não</button>
          </div>
        ))}
      </div>
    </Painel>
  );
}
