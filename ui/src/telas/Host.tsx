/**
 * Ficha do host: o que o Atlas sabe de uma máquina, aberta pelo clique no host da Astrometria
 * (e pelos links "ficha" de Alertas, Frota e alertas do Grafana).
 *  - inventário e etiquetas; saúde agora com gráfico de 7 dias por métrica;
 *  - o que está pedindo atenção (casos e alertas do Grafana, mesmas linhas da tela Alertas);
 *  - histórico: findings de 30 dias, chamados do Jira que citam o host, notas do Obsidian, missões.
 * Só leitura. Agir no host é por missão (despachar), com o portão.
 */
import { useState } from "react";
import { web, webSe, useDados } from "../api.ts";
import { Painel, Lampada, COR, desde, ROTULO_SEV, EtiquetaAmbiente, ambienteDoCaso, type Ambiente } from "../pecas.tsx";
import { t, nomeDaEstacao } from "../vocabulario.ts";
import { Linha, grupoDoCaso, sevDoGrafana, type Item } from "./Alertas.tsx";
import { Despachar } from "./Missoes.tsx";
import { descreverNome } from "../nome-host.ts";

const LIMIARES: Record<string, [number, number]> = { mem: [90, 95], load: [1.5, 3] };
const limiar = (m: string): [number, number] | null => (m.startsWith("disk:") ? [80, 90] : LIMIARES[m] ?? null);
const nomeMetrica = (m: string) => m.startsWith("disk_eta:") ? `${m.slice(9)} enche` : m.startsWith("disk:") ? `disco ${m.slice(5)}` : m === "mem" ? "memória" : m === "load" ? "carga por CPU" : m;
const valorMetrica = (m: string, v: number) => m.startsWith("disk_eta:") ? `em ${v >= 48 ? `${Math.round(v / 24)} d` : `${Math.round(v)} h`}` : m === "load" ? v.toFixed(2) : `${v.toFixed(1)}%`;
const lamp = (s: string) => (s === "crit" ? "crit" : s === "warn" ? "atencao" : s === "ok" ? "ok" : "sem-dado");

/** Mini gráfico de 7 dias (SVG puro), com as faixas de atenção e crítico. */
function Grafico({ pontos, metrica }: { pontos: Array<[number, number]>; metrica: string }) {
  if (!pontos?.length) return <div className="fraco pequeno">sem histórico</div>;
  const W = 260, H = 54;
  const lim = limiar(metrica);
  const ts = pontos.map((p) => p[0]), vs = pontos.map((p) => p[1]);
  const t0 = Math.min(...ts), t1 = Math.max(...ts) || t0 + 1;
  const vMax = Math.max(...vs, lim ? lim[1] * 1.05 : 0, metrica.startsWith("disk:") || metrica === "mem" ? 100 : 0.01);
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (v: number) => H - (v / vMax) * (H - 4) - 2;
  const caminho = pontos.map(([t, v], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const ultimo = vs[vs.length - 1];
  const cor = lim && ultimo >= lim[1] ? "var(--alerta)" : lim && ultimo >= lim[0] ? "var(--aguardo)" : "var(--saude)";
  return (
    <svg className="mini-grafico" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img"
      aria-label={`${nomeMetrica(metrica)} nos últimos dias: de ${Math.min(...vs).toFixed(1)} a ${Math.max(...vs).toFixed(1)}`}>
      {lim && <>
        <line x1="0" x2={W} y1={y(lim[0])} y2={y(lim[0])} className="limiar atencao" />
        <line x1="0" x2={W} y1={y(lim[1])} y2={y(lim[1])} className="limiar crit" />
      </>}
      <path d={`${caminho} L${W},${H} L0,${H} Z`} fill={cor} opacity="0.12" />
      <path d={caminho} fill="none" stroke={cor} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Host({ nome }: { nome: string }) {
  const f = useDados(() => web(`/api/host?nome=${encodeURIComponent(nome)}`), 60000, [nome]);
  const x = useDados(() => webSe("casos", `/api/host/extras?nome=${encodeURIComponent(nome)}`), 120000, [nome]);
  const [despachar, setDespachar] = useState(false);
  const d = f.dados;
  const inv = d?.inventario;
  const hostname = d?.hostname ?? nome;
  const amb: Ambiente | null = inv ? (inv.cluster?.includes("fea") ? "fea" : inv.ambiente) : "prod";

  const atuais: any[] = d?.atuais ?? [];
  const metricas = atuais.filter((m) => !m.metric.startsWith("disk_eta:"));
  const eta = (m: string) => atuais.find((a) => a.metric === `disk_eta:${m.slice(5)}`);
  const pior = atuais.reduce((p: string, m: any) => ({ crit: 3, warn: 2, "no-data": 1, ok: 0 } as any)[m.severity] > ({ crit: 3, warn: 2, "no-data": 1, ok: 0 } as any)[p] ? m.severity : p, atuais.length ? "ok" : "no-data");

  const itens: Item[] = [
    ...(x.dados?.casos ?? []).map((c: any): Item => ({
      id: `caso-${c.id}`, grupo: grupoDoCaso(c) === "cert" ? "host" : (grupoDoCaso(c) as any), sev: c.severity === "crit" ? "crit" : "warn",
      amb: ambienteDoCaso({ ...c, ambiente: amb }), protegido: c.classe === "protegido", desde: c.criado_em, caso: c, texto: c.titulo,
    })),
    ...(x.dados?.alertas ?? []).map((a: any): Item => ({
      id: `gf-${a.chave}`, grupo: "grafana", sev: sevDoGrafana(a.severidade) as any, amb: a.ambiente ?? null, desde: a.desde, alerta: a, texto: a.dados.nome,
    })),
  ];
  const abertos = (d?.findings ?? []).filter((x: any) => x.status === "aberto");
  const resolvidos = (d?.findings ?? []).filter((x: any) => x.status !== "aberto");
  const voltar = () => {
    try { if (inv?.cluster) sessionStorage.setItem("atlas.mapa.ir", inv.cluster); } catch { /* volta ao universo */ }
    location.hash = "ponte";
  };

  return (
    <div className="grade">
      <Painel titulo={`Host · ${hostname}`} cor={COR.saude} classe="c12 host-ficha" acoes={<>
        <button className="pilula contorno" onClick={voltar} style={{ ["--cor" as any]: COR.frota }}>{t("host.voltar-ao-mapa")}</button>
        <button className="pilula" style={{ ["--cor" as any]: COR.missao }} onClick={() => setDespachar(!despachar)}>{despachar ? "fechar" : t("host.despachar")}</button>
      </>}>
        <div className="host-cab">
          <Lampada estado={lamp(pior)} titulo={ROTULO_SEV[pior] ?? pior} />
          <span className="host-nome">{hostname}</span>
          <EtiquetaAmbiente amb={amb} protegido={inv?.protegido} />
          {descreverNome(hostname) && <span className="fraco">{descreverNome(hostname)}</span>}
        </div>
        {inv ? <div className="host-meta pequeno">
          <span><b>cluster</b> <a href="#ponte" onClick={(e) => { e.preventDefault(); voltar(); }}>{inv.cluster}</a></span>
          <span><b>papel</b> {inv.papel ?? "-"}</span>
          <span><b>IP</b> <span className="dado">{inv.ip ?? "-"}</span></span>
          <span><b>grupos</b> {(inv.grupos ?? []).join(", ") || "-"}</span>
          <span><b>fonte</b> {inv.procedencia ?? "-"}</span>
          <span><b>conferido no cluster</b> {inv.verificado_em ? desde(inv.verificado_em) : "ainda não"}</span>
          {inv.protegido && <span className="aviso" style={{ margin: 0 }}>Protegido: {inv.protegido_motivo ?? "nenhum agente age aqui"}</span>}
          {!inv.ativo && <span className="aviso" style={{ margin: 0 }}>Fora do inventário ativo.</span>}
        </div> : d && <div className="aviso">Este host não está no inventário do Atlas: ele conta como produção.</div>}
        {despachar && <div style={{ marginTop: 10 }}><Despachar contexto={{ tipo: "host", ref: hostname }} aoCriar={(id) => { location.hash = `missao-${id}`; }}
          pronta={{ titulo: `Verificar o host ${hostname}`, autonomia: "plano", resumo: `Verificar a saúde do ${hostname}: o que está fora do normal, a causa com evidência e o que fazer.`,
            pedido: "Verifique a saúde deste host a partir do contexto (medidas, tendência, alertas, chamados e notas): o que está fora do normal, a causa com evidência e o que fazer, com os comandos exatos. Se estiver tudo bem, diga em poucas linhas." }} /></div>}
        {f.erro && <div className="aviso erro">{f.erro}</div>}
      </Painel>

      <Painel titulo={`Saúde${d?.run?.finished_at ? ` · medido ${desde(d.run.finished_at)}` : ""}`} cor={COR.saude} classe="c12">
        {metricas.length ? <div className="host-metricas">
          {metricas.map((m) => {
            const e = m.metric.startsWith("disk:") ? eta(m.metric) : null;
            return (
              <div key={m.metric} className="cartao-metrica">
                <div className="topo"><Lampada estado={lamp(m.severity)} /><span>{nomeMetrica(m.metric)}</span><b className="dado">{m.value == null ? "-" : valorMetrica(m.metric, Number(m.value))}</b></div>
                <Grafico pontos={d?.series?.[m.metric] ?? []} metrica={m.metric} />
                {e && <div className={`pequeno ${e.severity !== "ok" ? "" : "fraco"}`}>enche {valorMetrica(e.metric, Number(e.value))}</div>}
              </div>
            );
          })}
        </div> : d && <div className="vazio">{t("host.sem-telemetria")} <a href="#frota">{nomeDaEstacao("frota")}</a>; alertas, se houver, vêm do Grafana ou do Zabbix.</div>}
        {d && Object.keys(d.series ?? {}).length > 0 && <div className="fraco pequeno" style={{ marginTop: 6 }}>Gráficos dos últimos 7 dias (o pior valor de cada intervalo). Linhas: atenção e crítico.</div>}
      </Painel>

      <Painel titulo={`Agora · ${itens.length + abertos.length ? `${itens.length} alerta(s)` : "nada pedindo atenção"}`} cor={COR.alerta} classe="c7">
        {itens.map((i) => <Linha key={i.id} it={i} grafanaDoCaso={() => []} aoMudar={() => x.recarregar()} />)}
        {!itens.length && abertos.map((a: any) => <div key={a.id} className="linha-lista"><Lampada estado={lamp(a.severity)} /><div className="meio"><div className="titulo">{a.titulo}</div><div className="fraco pequeno">aberto {desde(a.first_seen)}</div></div></div>)}
        {!itens.length && !abertos.length && <div className="vazio">Nenhum alerta aberto neste host.</div>}
        {x.erro && <div className="aviso erro">{x.erro}</div>}
      </Painel>

      <Painel titulo="Histórico" cor={COR.comms} classe="c5">
        <details className="grupo-alertas" open style={{ ["--cor" as any]: COR.comms }}>
          <summary>Chamados<span className="n">{x.dados?.chamados?.length ?? "…"}</span></summary>
          {x.dados?.erro_jira && <div className="aviso erro">Jira: {x.dados.erro_jira}</div>}
          {(x.dados?.chamados ?? []).map((c: any) => (
            <div key={c.key} className="linha-lista">
              <Lampada estado={c.categoria === "done" ? "ok" : "atencao"} titulo={c.status} />
              <div className="meio">
                <div className="titulo"><a href={c.url} target="_blank" rel="noreferrer" className="dado">{c.key}</a> {c.titulo}</div>
                <div className="fraco pequeno">{c.status} · {c.responsavel ?? "sem responsável"} · aberto {desde(c.criado)} · <a href={`#diario?chamado=${c.key}`}>{t("host.chamado.diario")}</a></div>
              </div>
            </div>
          ))}
          {x.dados && !x.dados.chamados?.length && !x.dados.erro_jira && <div className="vazio">Nenhum chamado cita este host.</div>}
        </details>
        <details className="grupo-alertas" style={{ ["--cor" as any]: COR.comms }}>
          <summary>Notas do Obsidian<span className="n">{x.dados?.notas?.length ?? "…"}</span></summary>
          {(x.dados?.notas ?? []).map((n: any) => (
            <a key={n.caminho} className="linha-lista" href={`#diario?nota=${encodeURIComponent(n.caminho)}`} style={{ textDecoration: "none", color: "inherit" }}>
              <span className="selo-plat" style={{ ["--cor" as any]: COR.comms }}>{n.tipo}</span>
              <div className="meio"><div className="titulo">{n.titulo}</div>{n.quando && <div className="fraco pequeno">{String(n.quando).slice(0, 10)}</div>}</div>
            </a>
          ))}
        </details>
        <details className="grupo-alertas" style={{ ["--cor" as any]: COR.comms }}>
          <summary>Findings resolvidos (30 dias)<span className="n">{resolvidos.length}</span></summary>
          {resolvidos.map((r: any) => <div key={r.id} className="linha-lista"><Lampada estado="ok" /><div className="meio"><div className="titulo">{r.titulo}</div><div className="fraco pequeno">pior {ROTULO_SEV[r.pior_severity] ?? r.pior_severity} · de {desde(r.first_seen)} até {desde(r.resolved_at)} · {r.ocorrencias} medições</div></div></div>)}
        </details>
        <details className="grupo-alertas" style={{ ["--cor" as any]: COR.comms }}>
          <summary>Missões<span className="n">{d?.missoes?.length ?? 0}</span></summary>
          {(d?.missoes ?? []).map((m: any) => <a key={m.id} className="linha-lista" href={`#missao-${m.id}`} style={{ textDecoration: "none", color: "inherit" }}><Lampada estado={m.estado} /><div className="meio"><div className="titulo">{m.titulo}</div><div className="fraco pequeno">{m.estado} · {desde(m.terminada_em ?? m.criada_em)}</div></div></a>)}
        </details>
        <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
          <a className="pilula contorno" href={`#diario?q=${encodeURIComponent(hostname)}`} style={{ textDecoration: "none", ["--cor" as any]: COR.comms }}>{t("host.buscar-no-diario")}</a>
        </div>
      </Painel>
    </div>
  );
}
