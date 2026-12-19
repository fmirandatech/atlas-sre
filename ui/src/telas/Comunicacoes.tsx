/** Comunicações: frentes (com quem está a bola) e cobranças com o rascunho pronto. */
import { useState } from "react";
import { web, postar, useDados } from "../api.ts";
import { Painel, Copiar, COR, desde } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { Despachar } from "./Missoes.tsx";

const PRIO: Record<string, number> = { alta: 0, media: 1, baixa: 2, arquivar: 3 };
const ROTULO_PRIO: Record<string, string> = { alta: "prioridade alta", media: "prioridade média", baixa: "prioridade baixa", arquivar: "candidato a arquivar" };

export function Comunicacoes() {
  const fr = useDados(() => web("/api/frentes"), 120000);
  const [filtro, setFiltro] = useState<"comigo" | "outro" | "todas">("comigo");
  const [aberta, setAberta] = useState<string | null>(null);
  const run = fr.dados?.run;
  const sint = new Map<string, any>((run?.sintese?.frentes ?? []).map((x: any) => [x.id, x]));
  const sc = new Map<string, any>((run?.sintese?.cobrancas ?? []).map((x: any) => [x.id, x]));
  let frentes = (run?.dados?.frentes ?? []).map((f: any) => ({ ...f, s: sint.get(f.id) }));
  if (filtro !== "todas") frentes = frentes.filter((f: any) => f.bola.com === filtro);
  frentes.sort((a: any, b: any) => (PRIO[a.s?.prioridade] ?? 1) - (PRIO[b.s?.prioridade] ?? 1) || b.dias - a.dias);
  const cobr = (run?.dados?.cobrancas ?? []).map((c: any) => ({ ...c, s: sc.get(c.id) })).filter((c: any) => c.s?.vale_cobrar !== false);

  return (
    <div className="grade">
      <Painel titulo="Panorama" cor={COR.comms} classe="c12" acoes={<>
        <span className="fraco pequeno">montado {desde(run?.criado_em)}</span>
        <button className="pilula contorno" style={{ ["--cor" as any]: COR.comms }} disabled={fr.dados?.pedido} onClick={async () => { await postar("web", "/api/frentes/atualizar"); fr.recarregar(); }}>{fr.dados?.pedido ? "atualização pedida" : "atualizar agora"}</button>
      </>}>
        <div>{run?.sintese?.panorama ?? "Frentes ainda não montadas."}</div>
      </Painel>

      <Painel titulo={`Frentes (${frentes.length})`} cor={COR.comms} classe="c7" acoes={<>
        {(["comigo", "outro", "todas"] as const).map((f) => (
          <button key={f} className={`pilula ${filtro === f ? "" : "contorno"}`} style={{ ["--cor" as any]: COR.comms }} onClick={() => setFiltro(f)}>{f === "comigo" ? "com você" : f === "outro" ? "com outros" : "todas"}</button>
        ))}
      </>}>
        {frentes.slice(0, 60).map((f: any) => (
          <div key={f.id} className="linha-lista" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
              {f.principal ? <a href={f.principal.url} target="_blank" rel="noreferrer" className="dado">{f.principal.ref}</a> : <span className="etiqueta">sessão</span>}
              <b>{f.titulo}</b>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "4px 0" }}>
              {f.s && <span className="etiqueta" style={{ ["--cor" as any]: f.s.prioridade === "alta" ? COR.alerta : COR.comms }}>{ROTULO_PRIO[f.s.prioridade]}</span>}
              <span className="etiqueta" style={{ ["--cor" as any]: f.bola.com === "comigo" ? "var(--aguardo)" : "var(--texto-fraco)" }}>{f.bola.com === "comigo" ? "bola com você" : `esperando ${f.bola.quem}`} há {Math.floor(f.dias)} d</span>
            </div>
            {f.s && <><div className="pequeno">{f.s.estado}</div><div className="pequeno"><b>Próximo passo:</b> {f.s.proximo_passo}</div></>}
            <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
              <button className="pilula contorno" style={{ ["--cor" as any]: COR.missao }} onClick={() => setAberta(aberta === f.id ? null : f.id)}>{aberta === f.id ? "fechar" : t("missoes.despachar.botao")}</button>
              {f.sessoes?.[0]?.retomar && <Copiar texto={f.sessoes[0].retomar} rotulo="retomar sessão" />}
            </div>
            {aberta === f.id && <div style={{ marginTop: 8 }}><Despachar contexto={{ tipo: "frente", ref: f.id }} aoCriar={(id) => { location.hash = `missao-${id}`; }}
              pronta={{ titulo: `Frente: ${f.titulo ?? f.id}`.slice(0, 140), resumo: `Atualizar a frente "${f.titulo ?? f.id}": situação, com quem está a bola e o próximo passo.`,
                pedido: "A partir do contexto desta frente, diga a situação real, com quem está a bola e desde quando, e o próximo passo. Se valer cobrar alguém, deixe a mensagem pronta em 1ª pessoa." }} /></div>}
          </div>
        ))}
      </Painel>

      <Painel titulo={`Cobranças (${cobr.length})`} cor={COR.comms} classe="c5 inteira-no-tab">
        {cobr.map((c: any) => (
          <div key={c.id} className="linha-lista" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <div><a href={c.url} target="_blank" rel="noreferrer" className="dado">{c.ref}</a> <b>{c.titulo}</b></div>
            <div className="fraco pequeno">esperando {c.quem} há {c.dias} d · {c.s?.porque}</div>
            {c.s?.rascunho && <><pre className="cmd" style={{ fontFamily: "var(--rotulo)" }}>{c.s.rascunho}</pre><div><Copiar texto={c.s.rascunho} rotulo="copiar mensagem" /></div></>}
          </div>
        ))}
      </Painel>
    </div>
  );
}
