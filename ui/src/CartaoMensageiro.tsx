/**
 * The body of the Mensageiro cards (issue #15): card 1 (send, at the origin), card 2 (open, at the destination, with
 * agent and mode), card 3 (release the reply, editable) and card 4 (continue the origin mission with the reply).
 * The parent card sends the decision; this part shows exactly what goes and collects the person's choices.
 */
import { useEffect } from "react";
import { core, useDados } from "./api.ts";
import { t } from "./vocabulario.ts";
import { AUTONOMIAS } from "../../src/core/autonomia.ts";
import { pareceSegredo } from "../../src/core/segredos.ts";
import { MODOS_DO_CARTAO } from "./mensageiro-logica.ts";

export interface EscolhaMensageiro { agente?: string; modo?: string; texto?: string }

export function CorpoMensageiro({ a, escolha, mudar }: { a: any; escolha: EscolhaMensageiro; mudar: (e: EscolhaMensageiro) => void }) {
  const p = a.pedido ?? {};
  const ags = useDados<any>(() => (a.categoria === "mensageiro-pedido" ? core("/agentes") : Promise.resolve(null)), 0, [a.id]);
  useEffect(() => {
    if (a.categoria === "mensageiro-pedido" && !escolha.agente) mudar({ ...escolha, agente: p.agente_sugerido, modo: escolha.modo ?? "propoe" });
    if (a.categoria === "mensageiro-resposta" && escolha.texto === undefined) mudar({ ...escolha, texto: p.resposta_final ?? p.resposta ?? "" });
  }, [a.id]);
  const origem = p.origem ? `${p.origem.pacote_nome} (${p.origem.pacote})` : "";
  // The select shows only real agents (no teams): keep the choice on one that is listed, so what is seen is what is sent.
  useEffect(() => {
    const ids: string[] = (ags.dados?.agentes ?? []).filter((x: any) => x.tipo !== "time").map((x: any) => x.id);
    if (a.categoria === "mensageiro-pedido" && ids.length && !ids.includes(escolha.agente ?? "")) mudar({ ...escolha, agente: ids.includes(p.agente_sugerido) ? p.agente_sugerido : ids[0] });
  }, [ags.dados]);

  if (a.categoria === "mensageiro-ida") return (
    <div className="pedido-em-pacote">
      <div>{t("mensageiro.ida.titulo", { pacote: `${p.destino_nome} (${p.destino})` })}</div>
      {p.continua ? <div className="pequeno fraco">{t("mensageiro.ida.continua", { n: p.continua })}</div> : null}
      {p.motivo ? <div className="pequeno">{t("mensageiro.motivo", { motivo: p.motivo })}</div> : null}
      <pre className="cmd" tabIndex={0} aria-label={t("missao.pedido-em-pacote.texto")}>{p.texto}</pre>
      <div className="pequeno fraco">{t("mensageiro.ida.efeito")}</div>
    </div>
  );
  if (a.categoria === "mensageiro-pedido") {
    const lista: any[] = (ags.dados?.agentes ?? []).filter((x: any) => x.tipo !== "time");
    return (
      <div className="pedido-em-pacote">
        <div>{t("mensageiro.pedido.titulo", { pacote: origem })}</div>
        <dl>
          <dt>{t("mensageiro.pedido.aprovou")}</dt><dd>{p.aprovou}</dd>
          {p.motivo ? <><dt>{t("mensageiro.pedido.motivo")}</dt><dd>{p.motivo}</dd></> : null}
          <dt>{t("missao.pedido-em-pacote.agente")}</dt>
          <dd><select value={escolha.agente ?? ""} onChange={(e) => mudar({ ...escolha, agente: e.target.value })} aria-label={t("missao.pedido-em-pacote.agente")}>
            {lista.map((x) => <option key={x.id} value={x.id}>{x.nome} (@{x.id}){x.id === p.agente_sugerido ? ` · ${t("mensageiro.pedido.sugerido")}` : ""}</option>)}
          </select></dd>
          <dt>{t("missao.pedido-em-pacote.modo")}</dt>
          <dd><select value={escolha.modo ?? "propoe"} onChange={(e) => mudar({ ...escolha, modo: e.target.value })} aria-label={t("missao.pedido-em-pacote.modo")}>
            {MODOS_DO_CARTAO.map((m) => <option key={m} value={m}>{AUTONOMIAS[m]}</option>)}
          </select></dd>
        </dl>
        {p.anterior ? <details><summary className="pequeno">{t("mensageiro.pedido.anterior")}</summary><pre className="cmd">{p.anterior.texto}</pre><pre className="cmd">{p.anterior.resposta ?? "-"}</pre></details> : null}
        <pre className="cmd" tabIndex={0} aria-label={t("missao.pedido-em-pacote.texto")}>{p.texto}</pre>
        <div className="pequeno fraco">{t("mensageiro.pedido.efeito")}</div>
        <div className="pequeno">{t("mensageiro.motivo-vai", { pacote: origem })}</div>
      </div>
    );
  }
  if (a.categoria === "mensageiro-resposta") {
    const s = escolha.texto ? pareceSegredo(escolha.texto) : null;
    return (
      <div className="pedido-em-pacote">
        <div>{t("mensageiro.resposta.titulo", { pacote: origem })}</div>
        <textarea className="resposta-mensageiro" value={escolha.texto ?? ""} onChange={(e) => mudar({ ...escolha, texto: e.target.value })} rows={14} aria-label={t("mensageiro.resposta.rotulo")} />
        {s && <div className="pequeno" role="alert">{t("mensageiro.resposta.segredo", { tipo: s })}</div>}
        <div className="pequeno fraco">{t("mensageiro.resposta.efeito")}</div>
        <div className="pequeno">{t("mensageiro.motivo-vai", { pacote: origem })}</div>
      </div>
    );
  }
  return (
    <div className="pedido-em-pacote">
      <div>{t("mensageiro.continuar.titulo", { pacote: `${p.destino_nome} (${p.destino})` })}</div>
      <pre className="cmd" tabIndex={0}>{p.resposta}</pre>
      <div className="pequeno fraco">{t("mensageiro.continuar.efeito")}</div>
    </div>
  );
}

/** The requests this mission made to other packages, in thread order (origin side). */
export function PedidosAPacotes({ lista }: { lista: { id: number; nivel: number; destino_nome: string; estado: string; texto: string; resposta: string | null; motivo_retorno: string | null }[] }) {
  if (!lista.length) return null;
  return (
    <div className="pedidos-a-pacotes">
      {lista.map((x) => (
        <div key={x.id} style={{ marginLeft: x.nivel * 18 }}>
          <b>{t("mensageiro.lista.item", { n: x.id, pacote: x.destino_nome })}</b> <span className="etiqueta">{t(`mensageiro.estado.${x.estado.replace(/_/g, "-")}` as any)}</span>
          <div className="pequeno fraco">{x.texto.slice(0, 240)}</div>
          {x.motivo_retorno && <div className="pequeno">{t("mensageiro.motivo", { motivo: x.motivo_retorno })}</div>}
          {x.resposta && <details><summary className="pequeno">{t("mensageiro.lista.resposta")}</summary><pre className="cmd">{x.resposta}</pre></details>}
        </div>
      ))}
    </div>
  );
}
