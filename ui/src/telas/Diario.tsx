/**
 * Diário de bordo (starlogs): as notas do Obsidian lidas dentro do Atlas, sem abrir o Obsidian.
 * Linha do tempo por data de bordo (sessões do Claude Code e do Copilot, missões do Atlas e notas do
 * investigador) e um leitor que segue os [[links]] (chamado, sessão), com "voltar".
 * Só leitura: quem escreve no diário é o atlas-core (fim de missão e cliques do operador) e as sessões.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { web, useDados } from "../api.ts";
import { Painel, Md, Copiar, COR, desde, dataDeBordo } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { vistaDoDiario, empilharNota } from "../estacoes-logica.ts";
import { faixaDaLargura } from "../layout-logica.ts";

const PLATAFORMAS: Record<string, { nome: string; cor: string }> = {
  "claude-code": { nome: "Claude Code", cor: "var(--frota)" },
  "copilot-cli": { nome: "Copilot", cor: "var(--informacao)" },
  atlas: { nome: "missão do Atlas", cor: "var(--missao)" },
  investigador: { nome: "investigador", cor: "var(--saude)" },
  antigravity: { nome: "Antigravity", cor: "var(--comms)" },
};
const plat = (p: string) => PLATAFORMAS[p] ?? { nome: p, cor: "var(--texto-fraco)" };

/** Rota: #diario?nota=<caminho>&chamado=<KEY> */
function lerHash() {
  const p = new URLSearchParams(location.hash.split("?")[1] ?? "");
  return { nota: p.get("nota"), chamado: p.get("chamado"), q: p.get("q") };
}

const diaPorExtenso = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });

function Leitor({ caminho, aoAbrir, voltar, podeVoltar, aLista }: { caminho: string; aoAbrir: (c: string) => void; voltar: () => void; podeVoltar: boolean; aLista: () => void }) {
  const n = useDados(() => web(`/api/diario/nota?caminho=${encodeURIComponent(caminho)}`), 0, [caminho]);
  const [erroLink, setErroLink] = useState<string | null>(null);
  useEffect(() => setErroLink(null), [caminho]);
  const seguir = async (nome: string) => {
    try { aoAbrir((await web(`/api/diario/resolver?nome=${encodeURIComponent(nome)}`)).caminho); }
    catch { setErroLink(t("diario.nota.nao-existe", { nome })); }
  };
  const meta = n.dados?.meta ?? {};
  const ehChamado = caminho.startsWith(`${n.dados?.chamados ?? "Chamados"}/`);
  // O corpo já traz "# título" e, nas sessões, a linha do retomar: o leitor mostra o título no cabeçalho.
  const corpo = String(n.dados?.corpo ?? "").replace(/^\s*#\s+.+\n/, "").replace(/^\s*`cd [^`]+--resume [^`]+`\s*\n/, "");
  const titulo = meta.titulo || (ehChamado ? meta.chave : null) || caminho.split("/").pop()!.replace(/\.md$/, "");
  const obsidian = n.dados?.obsidian?.vault && `obsidian://open?vault=${encodeURIComponent(n.dados.obsidian.vault)}&file=${encodeURIComponent(`${n.dados?.pasta_vault ? `${n.dados.pasta_vault}/` : ""}${caminho.replace(/\.md$/, "")}`)}`;
  return (
    <div className="leitor-nota">
      <div className="leitor-barra">
        <button className="pilula contorno diario-a-lista" onClick={aLista}>← lista</button>
        {podeVoltar && <button className="pilula contorno" onClick={voltar}>← voltar</button>}
        <span className="fraco pequeno dado" title={caminho}>{caminho}</span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
          {meta.missao && <a className="pilula contorno" href={`#missao-${meta.missao}`} style={{ textDecoration: "none", ["--cor" as any]: COR.missao }}>ver missão {meta.missao}</a>}
          {meta.retomar && <Copiar texto={meta.retomar} rotulo="copiar retomar" />}
          {ehChamado && meta.link && <a className="pilula contorno" href={meta.link} target="_blank" rel="noreferrer" style={{ textDecoration: "none", ["--cor" as any]: COR.saude }}>abrir no {n.dados?.sistema ?? "sistema de chamados"}</a>}
          {obsidian && <a className="pilula contorno" href={obsidian} style={{ textDecoration: "none" }} title="opcional: abre a mesma nota no app do Obsidian">Obsidian</a>}
        </span>
      </div>
      <div className="leitura">
      {n.erro && <div className="aviso erro">{n.erro}</div>}
      {n.dados && <>
        <h2 className="leitor-titulo">{titulo}</h2>
        <div className="fraco pequeno leitor-meta">
          {meta.plataforma && <span className="selo-plat" style={{ ["--cor" as any]: plat(meta.plataforma).cor }}>{plat(meta.plataforma).nome}</span>}
          {meta.tipo === "pacote-atlas" && <span className="selo-plat" style={{ ["--cor" as any]: plat("investigador").cor }}>investigador</span>}
          {meta.inicio && <span>{t("diario.nota.inicio", { bordo: dataDeBordo(String(meta.inicio).replace(" ", "T")), inicio: meta.inicio })}{meta.fim ? ` até ${String(meta.fim).slice(-5)}` : ""}</span>}
          {ehChamado && [meta.host, meta.familia, meta.status_local].filter(Boolean).map((x: string) => <span key={x}>{x}</span>)}
          {meta.custo_usd && <span>US$ {Number(meta.custo_usd).toFixed(2)}</span>}
          {Array.isArray(meta.chamados) && meta.chamados.map((k: string) => <a key={k} href="#" className="wiki" onClick={(e) => { e.preventDefault(); seguir(k); }}>{k}</a>)}
          <span>atualizada {desde(new Date(n.dados.mtime).toISOString())}</span>
        </div>
        {erroLink && <div className="aviso">{erroLink}</div>}
        <Md texto={corpo} aoWiki={seguir} />
      </>}
      </div>
    </div>
  );
}

export function Diario() {
  const inicial = lerHash();
  const [q, setQ] = useState(inicial.q ?? "");
  const [busca, setBusca] = useState(inicial.q ?? "");
  const [plataforma, setPlataforma] = useState("");
  const [chamado, setChamado] = useState(inicial.chamado ?? "");
  const [dias, setDias] = useState(30);
  const [completo, setCompleto] = useState(!!inicial.q);
  const [pilha, setPilha] = useState<string[]>(inicial.nota ? [inicial.nota] : []);
  // No celular e no tablet cabe um painel por vez: a lista, ou a nota que o operador escolheu.
  const [escolheu, setEscolheu] = useState(!!inicial.nota);

  useEffect(() => { const t = setTimeout(() => setBusca(q), 300); return () => clearTimeout(t); }, [q]);
  const params = new URLSearchParams({ q: busca, plataforma, chamado, dias: String(dias), completo: completo ? "1" : "" });
  const d = useDados(() => web(`/api/diario?${params}`), 60000, [params.toString()]);
  const entradas: any[] = d.dados?.entradas ?? [];

  const atual = pilha.at(-1) ?? null;
  const abrir = (c: string) => {
    setPilha((p) => empilharNota(p, c));
    setEscolheu(true);
    history.replaceState(null, "", `#diario?nota=${encodeURIComponent(c)}`);
  };
  const voltar = () => setPilha((p) => p.slice(0, -1));
  const aLista = () => { setEscolheu(false); history.replaceState(null, "", "#diario"); };
  // Abre a mais recente quando não há nota escolhida.
  useEffect(() => { if (!atual && entradas[0]) setPilha([entradas[0].caminho]); }, [entradas[0]?.caminho]);

  // Na tela estreita, ao trocar de painel, o topo dele aparece (a rolagem da lista não vale para a nota).
  const vista = vistaDoDiario(escolheu, atual);
  const grade = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const f = faixaDaLargura(innerWidth);
    if (f === "tel" || f === "tab") grade.current?.scrollIntoView({ block: "start" });
  }, [vista, atual]);

  const porDia = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const e of entradas) { const k = String(e.inicio).slice(0, 10); (m.get(k) ?? m.set(k, []).get(k)!).push(e); }
    return [...m.entries()];
  }, [entradas]);

  return (
    <div ref={grade} className={`grade diario ${vista === "leitor" ? "lendo" : ""}`}>
      <Painel titulo={`${t("diario.titulo")}${d.dados ? ` · ${d.dados.total}` : ""}`} cor={COR.comms} classe="c5 diario-lista inteira-no-tab">
        <div className="filtros-diario">
          <input className="busca-diario" placeholder="buscar (título, resumo, chamado)" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("diario.busca.aria")} />
          <div className="filtros-rolam diario-chips">
          <div className="grupo-filtro">
            <button className={`chip ${!plataforma ? "on" : ""}`} style={{ ["--cor" as any]: COR.comms }} onClick={() => setPlataforma("")}>todas</button>
            {Object.entries(d.dados?.plataformas ?? {}).map(([p, n]) => (
              <button key={p} className={`chip ${plataforma === p ? "on" : ""}`} style={{ ["--cor" as any]: plat(p).cor }} onClick={() => setPlataforma(plataforma === p ? "" : p)}>{plat(p).nome}<span className="n">{n as number}</span></button>
            ))}
          </div>
          <div className="grupo-filtro"><span className="rotulo">período</span>
            {[7, 30, 90, 3650].map((x) => <button key={x} className={`chip ${dias === x ? "on" : ""}`} style={{ ["--cor" as any]: COR.comms }} onClick={() => setDias(x)}>{x === 3650 ? "tudo" : `${x} d`}</button>)}
            <button className={`chip ${completo ? "on" : ""}`} style={{ ["--cor" as any]: COR.comms }} onClick={() => setCompleto(!completo)} title="procura também no texto inteiro das notas">texto inteiro</button>
          </div>
          {chamado && <div className="grupo-filtro"><span className="rotulo">chamado</span><button className="chip on" style={{ ["--cor" as any]: COR.saude }} onClick={() => setChamado("")}>{chamado} ✕</button></div>}
          </div>
        </div>
        {d.dados && !d.dados.vault && <div className="aviso erro">{t("diario.sem-pasta")}</div>}
        <div className="linha-tempo">
          {porDia.map(([dia, es]) => (
            <div key={dia} className="dia-diario">
              <div className="dia-cab"><span className="marca-dia">{t("diario.dia.marca", { bordo: es[0].bordo, data: String(es[0].inicio).slice(0, 10).split("-").reverse().join("/") })}</span><span className="fraco pequeno">{diaPorExtenso(es[0].inicio)}</span></div>
              {es.map((e) => (
                <button key={e.caminho} className={`entrada-diario ${atual === e.caminho ? "atual" : ""}`} style={{ ["--cor" as any]: plat(e.plataforma).cor }} onClick={() => abrir(e.caminho)}>
                  <div className="topo">
                    <span className="hora dado">{String(e.inicio).slice(11, 16)}</span>
                    <span className="selo-plat">{plat(e.plataforma).nome}</span>
                    {e.chamados.slice(0, 3).map((k: string) => <span key={k} className="chave" onClick={(ev) => { ev.stopPropagation(); setChamado(k); }} title="filtrar por este chamado">{k}</span>)}
                    {e.chamados.length > 3 && <span className="fraco pequeno">+{e.chamados.length - 3}</span>}
                  </div>
                  <div className="tit">{e.titulo}</div>
                  {e.resumo && <div className="res">{e.resumo}</div>}
                </button>
              ))}
            </div>
          ))}
          {d.dados && !entradas.length && <div className="vazio">Nenhum registro com estes filtros.</div>}
          {d.erro && <div className="aviso erro">{d.erro}</div>}
        </div>
      </Painel>
      <Painel titulo="Leitura" cor={COR.comms} classe="c7 diario-leitor">
        {atual ? <Leitor caminho={atual} aoAbrir={abrir} voltar={voltar} podeVoltar={pilha.length > 1} aLista={aLista} /> : <div className="vazio">Escolha um registro.</div>}
      </Painel>
    </div>
  );
}
