/**
 * Configuração: conexões SSH (o SSH config do pacote, em grupos e subgrupos como o mapa
 * estelar), kubeconfigs em uso, fontes do inventário e o histórico de mudanças.
 * A tela só pede: quem grava é o atlas-core, sempre com prévia, backup e conferência por ssh -G.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bipe } from "../som.ts";
import { core, web, postar, useDados, BASE, sobre } from "../api.ts";
import { abasVisiveis, rolarAoDetalhe } from "../config-abas.ts";
import { Painel, Lampada, COR, desde, Tabela } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { AbaSquads, AbaRepositorios } from "./CfgEsteira.tsx";
import { AbaPacotes } from "./AbaPacotes.tsx";
import { AbaContas } from "./AbaContas.tsx";
import { AbaTerminais } from "./AbaTerminais.tsx";
import { AbaIntegracoes } from "./AbaIntegracoes.tsx";
import { lerNomeHost, descreverNome, temConvencao } from "../nome-host.ts";
import { SeletorTema } from "./SeletorTema.tsx";
import { InterruptorMovimento } from "../InterruptorMovimento.tsx";

/** Selo PRD / HML pelo nome do host (convenção do banco); fora da convenção, nada. */
function Selo({ host }: { host: string }) {
  const n = lerNomeHost(host);
  if (!n?.classe) return null;
  return <span className={`selo ${n.classe === "prod" ? "prd" : "hml"}`} title={descreverNome(host) ?? ""}>{n.classe === "prod" ? "PRD" : "HML"}</span>;
}

/** Lâmpada de saúde do host, com o porquê no mouse. Cinza = o sensor não tem como medir (não é host com problema). */
function LampadaSaude({ s }: { s?: { pior: string; motivo: string | null } }) {
  const estado = s ? ({ crit: "crit", warn: "atencao", ok: "ok" } as any)[s.pior] ?? "fila" : "fila";
  const titulo = !s ? "fora do inventário de saúde (ainda não medido)"
    : s.pior === "no-data" ? `sem telemetria: ${s.motivo ?? "o host não tem série no Prometheus do hub"}`
    : s.pior === "ok" ? "medido: tudo dentro do limite" : s.pior === "warn" ? "medido: alguma medida em atenção" : "medido: alguma medida crítica";
  return <span title={titulo}><Lampada estado={estado} titulo={titulo} /></span>;
}

function LegendaSaude() {
  return (
    <div className="legenda-saude fraco pequeno">
      <span><Lampada estado="ok" /> ok</span><span><Lampada estado="atencao" /> atenção</span><span><Lampada estado="crit" /> crítico</span>
      <span title="Sem série de telemetria para este alvo no Prometheus configurado."><Lampada estado="fila" /> sem telemetria (não medido, não quer dizer problema)</span>
    </div>
  );
}

function LegendaNomes() {
  return (
    <details className="legenda-nomes">
      <summary>como ler o nome do host</summary>
      <div className="fraco">A convenção de nomes de host é do ambiente e virá declarada no pacote. Host fora do inventário conta como produção.</div>
    </details>
  );
}

const AMBIENTES = [
  { id: "dev", nome: "DEV" }, { id: "hmg", nome: "HMG" }, { id: "prd", nome: "PRD" }, { id: "", nome: "Sem ambiente" },
];
const TECNOLOGIAS = [
  { id: "swarm", nome: "Swarm" }, { id: "k8s", nome: "Kubernetes" }, { id: "dados", nome: "Mensageria e dados" }, { id: "outros", nome: "Outros serviços" },
];
const ROTULO_CLASSE: Record<string, string> = { prod: "produção", "nao-prod": "fora de produção" };

type Sel = { tipo: "host"; alias: string } | { tipo: "grupo"; nome: string } | { tipo: "novoHost"; grupo: string; subgrupo: string | null } | { tipo: "novoGrupo" } | null;

// ---- prévia e confirmação (toda gravação passa aqui) ---------------------------------

function Mudanca({ operacao, aoFechar, aoAplicar }: { operacao: any; aoFechar: () => void; aoAplicar: () => void }) {
  const p = useDados(() => postar("core", "/config/ssh/previa", { operacao }), 0, [JSON.stringify(operacao)]);
  const [estado, setEstado] = useState<"previa" | "gravando" | "feito">("previa");
  const [resultado, setResultado] = useState<any>(null);
  useEffect(() => { bipe("janela"); }, []);
  const [erro, setErro] = useState<string | null>(null);
  const confirmar = async () => {
    setEstado("gravando"); setErro(null);
    try { setResultado(await postar("core", "/config/ssh/aplicar", { operacao, versao: p.dados.versao })); setEstado("feito"); aoAplicar(); }
    catch (e: any) { setErro(e.message); setEstado("previa"); }
  };
  return (
    <div className="modal-fundo" role="dialog" aria-modal="true" aria-label="Prévia da mudança">
      <div className="modal">
        <h3>{estado === "feito" ? "Gravado" : "Prévia da mudança"}</h3>
        {p.erro && <div className="aviso erro">{p.erro}</div>}
        {erro && <div className="aviso erro">{erro}</div>}
        {p.dados && estado !== "feito" && <>
          <p>{p.dados.resumo}. Nada muda no arquivo além destas linhas:</p>
          <Diff linhas={p.dados.diff} />
          <p className="fraco pequeno">Antes de gravar: confiro o ssh -G de todos os hosts (só este pode mudar), faço backup em ~/.ssh/backups-atlas e gravo de uma vez.</p>
        </>}
        {estado === "feito" && resultado && <>
          <p>{resultado.resumo}.</p>
          <p className="fraco">Conferência: {resultado.conferencia.iguais} de {resultado.conferencia.nomes} hosts sem mudança{resultado.conferencia.mudaram.length ? ` · mudou: ${resultado.conferencia.mudaram.join(", ")}` : ""}.</p>
          <p className="fraco pequeno">O mapa e o inventário refletem isso na próxima atualização do inventário (aba Inventário, "atualizar agora").</p>
        </>}
        <div className="botoes">
          {estado !== "feito" && <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!p.dados || estado === "gravando"} onClick={confirmar}>{estado === "gravando" ? "conferindo e gravando…" : "confirmar e gravar"}</button>}
          <button className="pilula contorno" onClick={aoFechar}>{estado === "feito" ? "fechar" : "cancelar"}</button>
        </div>
      </div>
    </div>
  );
}

function Diff({ linhas }: { linhas: Array<{ tipo: string; linha: string; n: number }> }) {
  return (
    <pre className="diff">{linhas.map((d, i) => (
      <div key={i} className={d.tipo === "+" ? "mais" : d.tipo === "-" ? "menos" : ""}><span className="n">{d.n}</span>{d.tipo === "=" ? " " : d.tipo} {d.linha}</div>
    ))}</pre>
  );
}

// ---- conexões SSH ---------------------------------------------------------------------

function todosHosts(cfg: any) {
  const out: Array<{ h: any; grupo: string | null; subgrupo: string | null; campos: any }> = [];
  for (const g of cfg?.grupos ?? []) {
    for (const h of g.hosts) out.push({ h, grupo: g.nome, subgrupo: null, campos: g.campos });
    for (const s of g.subgrupos) for (const h of s.hosts) out.push({ h, grupo: g.nome, subgrupo: s.nome, campos: { ...g.campos, ...s.campos } });
  }
  for (const h of cfg?.foraDeGrupo ?? []) out.push({ h, grupo: null, subgrupo: null, campos: {} });
  return out;
}

function AbaSsh({ filtroCluster }: { filtroCluster: string | null }) {
  const cfg = useDados(() => core("/config/ssh"), 0);
  const inf = useDados(() => web("/api/infra"), 120000);
  const [busca, setBusca] = useState(filtroCluster ?? "");
  const [sel, setSel] = useState<Sel>(null);
  const [op, setOp] = useState<any>(null);
  const saude = useMemo(() => new Map<string, { pior: string; motivo: string | null }>((inf.dados?.clusters ?? []).flatMap((c: any) =>
    (c.hosts ?? []).map((h: any) => [h.hostname, { pior: h.pior, motivo: c.motivo ?? null }]))), [inf.dados]);
  const hosts = todosHosts(cfg.dados);
  const b = busca.trim().toLowerCase();
  const casa = (x: (typeof hosts)[number]) => !b || x.h.aliases.some((a: string) => a.toLowerCase().includes(b)) || (x.h.hostname ?? "").includes(b)
    || (x.h.nota ?? "").toLowerCase().includes(b) || (x.campos.cluster ?? "").includes(b) || (x.h.inventario?.cluster ?? "").includes(b) || (x.grupo ?? "").toLowerCase().includes(b);
  const grupos = cfg.dados?.grupos ?? [];

  const selHost = sel?.tipo === "host" ? hosts.find((x) => x.h.aliases[0] === sel.alias) : undefined;
  const selGrupo = sel?.tipo === "grupo" ? grupos.find((g: any) => g.nome === sel.nome) : undefined;
  // No celular e no tablet o detalhe fica embaixo da árvore: escolher um host leva até ele.
  const detalhe = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rolarAoDetalhe(sel?.tipo, window.innerWidth)) detalhe.current?.scrollIntoView({ block: "start" });
  }, [sel]);

  return (
    <div className="cfg-colunas">
      <div className="cfg-arvore">
        <div className="cfg-barra">
          <input placeholder="buscar host, IP, cluster ou grupo" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar conexões" />
          <button className="pilula" style={{ ["--cor" as any]: COR.frota }} onClick={() => setSel({ tipo: "novoGrupo" })}>novo grupo</button>
        </div>
        {cfg.erro && <div className="aviso erro">{cfg.erro}</div>}
        {cfg.dados && <div className="fraco pequeno" style={{ margin: "4px 0 8px" }}>{cfg.dados.arquivo} · {cfg.dados.total} hosts em {grupos.length} grupos</div>}
        {temConvencao && <LegendaNomes />}
        <LegendaSaude />
        {AMBIENTES.map((a) => {
          const gs = grupos.filter((g: any) => (g.campos.ambiente ?? "") === a.id);
          const visiveis = gs.filter((g: any) => !b || hosts.some((x) => x.grupo === g.nome && casa(x)) || g.nome.toLowerCase().includes(b));
          if (!visiveis.length) return null;
          return (
            <section key={a.id} className="cfg-amb">
              <h4>{a.id ? `Ambiente ${a.nome}` : a.nome}</h4>
              {visiveis.map((g: any) => {
                const hs = hosts.filter((x) => x.grupo === g.nome && casa(x));
                return (
                  <details key={g.nome} open={!!b} className="cfg-grupo">
                    <summary className={sel?.tipo === "grupo" && sel.nome === g.nome ? "ativo" : ""} onClick={() => setSel({ tipo: "grupo", nome: g.nome })}>
                      <span>{g.nome}</span><span className="fraco pequeno">{g.campos.cluster ?? ""} · {hosts.filter((x) => x.grupo === g.nome).length}</span>
                    </summary>
                    {[null, ...g.subgrupos.map((s: any) => s.nome)].map((sub) => {
                      const doSub = hs.filter((x) => x.subgrupo === sub);
                      if (sub !== null && !doSub.length && b) return null;
                      return (
                        <div key={sub ?? "_"} className="cfg-sub">
                          {sub && <div className="cfg-sub-titulo">{sub}</div>}
                          {doSub.map((x) => (
                            <button key={x.h.aliases[0]} className={`cfg-host ${sel?.tipo === "host" && sel.alias === x.h.aliases[0] ? "ativo" : ""}`} onClick={() => setSel({ tipo: "host", alias: x.h.aliases[0] })}>
                              <LampadaSaude s={saude.get(x.h.aliases[0].toUpperCase())} />
                              <span className="dado">{x.h.aliases[0]}</span><Selo host={x.h.aliases[0]} />
                              <span className="fraco pequeno">{x.h.nota ?? ""}</span>
                            </button>
                          ))}
                        </div>
                      );
                    })}
                  </details>
                );
              })}
            </section>
          );
        })}
      </div>

      <div ref={detalhe} className="cfg-detalhe">
        {!sel && <div className="vazio">{t("configuracao.ssh.vazio")}</div>}
        {selHost && <PainelHost key={selHost.h.aliases[0]} x={selHost} grupos={grupos} pedir={setOp} />}
        {selGrupo && <PainelGrupo key={selGrupo.nome} g={selGrupo} hosts={hosts.filter((x) => x.grupo === selGrupo.nome).length} pedir={setOp} novoHost={(sub) => setSel({ tipo: "novoHost", grupo: selGrupo.nome, subgrupo: sub })} />}
        {sel?.tipo === "novoHost" && <FormHost titulo={`Novo host em ${sel.grupo}${sel.subgrupo ? ` › ${sel.subgrupo}` : ""}`} aoSalvar={(host) => setOp({ op: "adicionarHost", grupo: sel.grupo, subgrupo: sel.subgrupo, host })} />}
        {sel?.tipo === "novoGrupo" && <FormGrupo aoSalvar={(nome, etiqueta) => setOp({ op: "criarGrupo", nome, etiqueta })} />}
      </div>

      {op && <Mudanca operacao={op} aoFechar={() => setOp(null)} aoAplicar={() => {
        cfg.recarregar();
        if (op.op === "removerHost" || op.op === "removerGrupo") setSel(null);
        if (op.op === "adicionarHost") setSel({ tipo: "host", alias: op.host.aliases[0] });
        if (op.op === "criarGrupo") setSel({ tipo: "grupo", nome: op.nome });
      }} />}
    </div>
  );
}

function FormHost({ titulo, inicial, aoSalvar, extra }: { titulo: string; inicial?: any; aoSalvar: (h: any) => void; extra?: ReactNode }) {
  const [f, setF] = useState({
    aliases: (inicial?.aliases ?? []).join(" "), hostname: inicial?.hostname ?? "", user: inicial?.user ?? "",
    port: inicial?.port ?? "", identityfile: inicial?.identityfile ?? "", nota: inicial?.nota ?? "",
  });
  const campo = (k: keyof typeof f, rotulo: string, dica = "", largo = false) => (
    <label className={`campo ${largo ? "largo" : ""}`}>{rotulo}
      <input value={f[k]} placeholder={dica} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <Painel titulo={titulo} cor={COR.frota}>
      <div className="formulario">
        {campo("aliases", "Nome (apelidos separados por espaço)", "web-09")}
        {campo("hostname", "Endereço (IP ou DNS)", "192.0.2.10")}
        {campo("user", "Usuário", "vazio = o das configurações compartilhadas (root)")}
        {campo("port", "Porta", "22")}
        {campo("identityfile", "Chave", "~/.ssh/id_rsa")}
        {campo("nota", "Nota (o que é esta máquina)", "ex.: Worker 3", true)}
      </div>
      <div className="botoes">
        <button className="pilula" style={{ ["--cor" as any]: COR.saude }} onClick={() => aoSalvar({ ...f, aliases: f.aliases.split(/\s+/).filter(Boolean) })}>ver prévia</button>
        {extra}
      </div>
    </Painel>
  );
}

function PainelHost({ x, grupos, pedir }: { x: any; grupos: any[]; pedir: (op: any) => void }) {
  const [destino, setDestino] = useState(`${x.grupo ?? ""}|${x.subgrupo ?? ""}`);
  const [teste, setTeste] = useState<string | null>(null);
  const alias = x.h.aliases[0];
  const inv = x.h.inventario;
  const testar = async () => { setTeste("testando…"); try { const r = await postar("core", "/config/ssh/testar", { alias }); setTeste(r.detalhe); } catch (e: any) { setTeste(e.message); } };
  const [g, s] = destino.split("|");
  return (
    <>
      <Painel titulo={alias} cor={COR.saude} acoes={<span className="fraco pequeno">{x.grupo ?? "fora de grupo"}{x.subgrupo ? ` › ${x.subgrupo}` : ""}</span>}>
        <div className="cfg-fatos">
          <div><span className="fraco">Pelo nome</span>{descreverNome(alias) ?? (temConvencao ? "fora da convenção de nomes (conta como produção)" : "sem convenção de nomes declarada no pacote")}</div>
          <div><span className="fraco">No inventário do Atlas</span>{inv ? `${inv.cluster} · ${ROTULO_CLASSE[inv.classe] ?? inv.classe}${inv.procedencia === "ssh-config" ? " · veio só deste arquivo" : inv.procedencia === "kube" ? " · veio do kubectl" : " · do inventário do pacote"}${inv.ativo ? "" : " · inativo"}` : "ainda não (aparece na próxima atualização do inventário)"}</div>
          <div><span className="fraco">Etiqueta do grupo</span>{[x.campos.cluster, x.campos.ambiente, x.campos.tecnologia, x.campos.papel].filter(Boolean).join(" · ") || "sem etiqueta"}</div>
          <div><span className="fraco">Alcance</span><button className="pilula contorno" onClick={testar}>testar porta 22</button> <span className="pequeno">{teste ?? "só abre a conexão TCP, não faz login"}</span></div>
        </div>
        <p className="fraco pequeno">A classe (produção ou não) que permite o Atlas agir vem do inventário do pacote e, para quem não está lá, do nome do host. Na dúvida, produção.</p>
      </Painel>
      <FormHost key={alias} titulo="Alterar" inicial={x.h} aoSalvar={(host) => pedir({ op: "alterarHost", alias, host })}
        extra={<button className="pilula contorno" style={{ ["--cor" as any]: COR.alerta }} onClick={() => pedir({ op: "removerHost", alias })}>remover do arquivo</button>} />
      <Painel titulo="Mover para outro grupo" cor={COR.comms}>
        <div className="botoes">
          <select value={destino} onChange={(e) => setDestino(e.target.value)} aria-label="Grupo de destino">
            {grupos.flatMap((gr: any) => [
              <option key={gr.nome} value={`${gr.nome}|`}>{gr.nome}</option>,
              ...gr.subgrupos.map((sb: any) => <option key={gr.nome + sb.nome} value={`${gr.nome}|${sb.nome}`}>{gr.nome} › {sb.nome}</option>),
            ])}
          </select>
          <button className="pilula" style={{ ["--cor" as any]: COR.comms }} disabled={destino === `${x.grupo ?? ""}|${x.subgrupo ?? ""}`}
            onClick={() => pedir({ op: "moverHost", alias, grupo: g, subgrupo: s || null })}>ver prévia</button>
        </div>
      </Painel>
    </>
  );
}

function CamposEtiqueta({ e, setE }: { e: any; setE: (e: any) => void }) {
  return <>
    <label className="campo">Cluster (id do inventário)<input value={e.cluster ?? ""} placeholder="swarm-prod" onChange={(v) => setE({ ...e, cluster: v.target.value })} /></label>
    <label className="campo">Ambiente
      <select value={e.ambiente ?? ""} onChange={(v) => setE({ ...e, ambiente: v.target.value })}>
        <option value="">sem ambiente</option>{AMBIENTES.filter((a) => a.id).map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
      </select>
    </label>
    <label className="campo">Tecnologia
      <select value={e.tecnologia ?? ""} onChange={(v) => setE({ ...e, tecnologia: v.target.value })}>
        <option value="">não informada</option>{TECNOLOGIAS.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
      </select>
    </label>
    <label className="campo">Papel padrão<input value={e.papel ?? ""} placeholder="workers, nginx, haproxy…" onChange={(v) => setE({ ...e, papel: v.target.value })} /></label>
  </>;
}

function PainelGrupo({ g, hosts, pedir, novoHost }: { g: any; hosts: number; pedir: (op: any) => void; novoHost: (sub: string | null) => void }) {
  const [e, setE] = useState({ ...g.campos });
  const [sub, setSub] = useState("");
  const [papelSub, setPapelSub] = useState("");
  return (
    <>
      <Painel key={g.nome} titulo={g.nome} cor={COR.frota} acoes={<span className="fraco pequeno">{hosts} hosts · {g.subgrupos.length} subgrupos</span>}>
        <div className="formulario"><CamposEtiqueta e={e} setE={setE} /></div>
        <div className="botoes">
          <button className="pilula" style={{ ["--cor" as any]: COR.saude }} onClick={() => pedir({ op: "editarGrupo", grupo: g.nome, etiqueta: e })}>salvar etiqueta (prévia)</button>
          <button className="pilula contorno" onClick={() => novoHost(null)}>novo host neste grupo</button>
          {hosts === 0 && <button className="pilula contorno" style={{ ["--cor" as any]: COR.alerta }} onClick={() => pedir({ op: "removerGrupo", grupo: g.nome })}>remover grupo vazio</button>}
        </div>
      </Painel>
      <Painel titulo="Subgrupos" cor={COR.comms}>
        {g.subgrupos.length ? g.subgrupos.map((s: any) => (
          <div key={s.nome} className="linha-lista">
            <div className="meio"><div className="titulo">{s.nome}</div><div className="fraco pequeno">{s.hosts.length} hosts{Object.keys(s.campos).length ? ` · ${Object.entries(s.campos).map(([k, v]) => `${k} ${v}`).join(" · ")}` : ""}</div></div>
            <button className="pilula contorno" onClick={() => novoHost(s.nome)}>novo host aqui</button>
            {!s.hosts.length && <button className="pilula contorno" style={{ ["--cor" as any]: COR.alerta }} onClick={() => pedir({ op: "removerSubgrupo", grupo: g.nome, subgrupo: s.nome })}>remover</button>}
          </div>
        )) : <div className="vazio">Sem subgrupos.</div>}
        <div className="formulario" style={{ marginTop: 8 }}>
          <label className="campo">Novo subgrupo<input value={sub} placeholder="Managers, Workers, Front nginx…" onChange={(v) => setSub(v.target.value)} /></label>
          <label className="campo">Papel dos hosts dele<input value={papelSub} placeholder="opcional: managers, workers, nginx" onChange={(v) => setPapelSub(v.target.value)} /></label>
        </div>
        <div className="botoes"><button className="pilula" style={{ ["--cor" as any]: COR.comms }} disabled={!sub.trim()} onClick={() => pedir({ op: "criarSubgrupo", grupo: g.nome, nome: sub, etiqueta: papelSub ? { papel: papelSub } : {} })}>criar subgrupo (prévia)</button></div>
      </Painel>
    </>
  );
}

function FormGrupo({ aoSalvar }: { aoSalvar: (nome: string, etiqueta: any) => void }) {
  const [nome, setNome] = useState("");
  const [e, setE] = useState<any>({ ambiente: "", tecnologia: "" });
  return (
    <Painel titulo="Novo grupo" cor={COR.frota}>
      <div className="formulario">
        <label className="campo largo">Nome<input value={nome} placeholder="ex.: Airflow HMG" onChange={(v) => setNome(v.target.value)} /></label>
        <CamposEtiqueta e={e} setE={setE} />
      </div>
      <p className="fraco pequeno">{t("configuracao.ssh.grupo")}</p>
      <div className="botoes"><button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!nome.trim()} onClick={() => aoSalvar(nome, e)}>ver prévia</button></div>
    </Painel>
  );
}

// ---- kubeconfigs ------------------------------------------------------------------------

function AbaKube() {
  const k = useDados(() => core("/config/kube"), 0);
  const [mudas, setMudas] = useState<Record<string, any>>({});
  const [testes, setTestes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const lista = (k.dados?.kubeconfigs ?? []).map((x: any) => ({ ...x, ...mudas[x.arquivo] }));
  const testar = async (arquivo: string) => {
    setTestes((t) => ({ ...t, [arquivo]: "perguntando ao cluster…" }));
    try { const r = await postar("core", "/config/kube/testar", { arquivo }); setTestes((t) => ({ ...t, [arquivo]: r.ok ? `${r.nos} nós (${r.prontos} prontos, ${r.masters} control-plane)` : r.detalhe })); }
    catch (e: any) { setTestes((t) => ({ ...t, [arquivo]: e.message })); }
  };
  const salvar = async () => {
    setMsg(null);
    try {
      const r = await postar("core", "/config/kube", { kubeconfigs: lista.map((x: any) => ({ arquivo: x.arquivo, usar: x.usar, ...(x.ambienteEscolhido ? { ambiente: x.ambienteEscolhido } : {}) })) });
      setMsg(`Salvo: ${r.usados} kubeconfigs em uso. Vale na próxima atualização do inventário.`); setMudas({}); k.recarregar();
    } catch (e: any) { setMsg(e.message); }
  };
  return (
    <Painel titulo="Kubeconfigs" cor={COR.saude} acoes={<button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!Object.keys(mudas).length} onClick={salvar}>salvar escolhas</button>}>
      <p className="fraco pequeno">Os kubeconfigs do pacote. Marcados = o inventário pergunta os nós desses clusters (kubectl get nodes, só leitura). Só se leem contexto e servidor; certificado e token não saem do arquivo.</p>
      {msg && <div className="aviso">{msg}</div>}
      <Tabela rotulo="Kubeconfigs">
          <thead><tr><th>usar</th><th>arquivo</th><th>cluster no Atlas</th><th>ambiente</th><th>servidor</th><th></th></tr></thead>
          <tbody>{lista.map((x: any) => (
            <tr key={x.arquivo} className={x.usar ? "" : "apagada"}>
              <td><input type="checkbox" checked={!!x.usar} aria-label={`usar ${x.arquivo}`} onChange={(e) => setMudas((m) => ({ ...m, [x.arquivo]: { ...m[x.arquivo], usar: e.target.checked } }))} /></td>
              <td className="dado">{x.arquivo}{x.duplicadoDe && <div className="fraco pequeno">mesmo servidor de {x.duplicadoDe}</div>}{!x.cluster && <div className="fraco pequeno">não é um cluster do inventário</div>}</td>
              <td className="dado">{x.cluster ?? <span className="fraco">nenhum</span>}</td>
              <td>{x.ambiente ? ({ dev: "DEV", staging: "HMG", prod: "PRD" } as any)[x.ambiente] : <span className="fraco">sem ambiente</span>}</td>
              <td className="dado pequeno">{x.servidor ?? <span className="fraco">não lido</span>}</td>
              <td>{x.cluster && <button className="pilula contorno" onClick={() => testar(x.arquivo)}>testar</button>}<div className="pequeno">{testes[x.arquivo] ?? ""}</div></td>
            </tr>
          ))}</tbody>
      </Tabela>
    </Painel>
  );
}

// ---- inventário -------------------------------------------------------------------------

function AbaInventario() {
  const i = useDados(() => core("/config/inventario"), 0);
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const v = f ?? (i.dados ? { fontes: i.dados.fontes, ssh_config: i.dados.ssh_config } : null);
  const r = i.dados?.ultimo?.relatorio;
  const salvar = async () => { try { await postar("core", "/config/inventario", v); setMsg("Salvo. Vale na próxima atualização."); setF(null); i.recarregar(); } catch (e: any) { setMsg(e.message); } };
  const atualizar = async () => { try { await postar("core", "/estacoes/inventario/disparar"); setMsg("Inventário disparado. O relatório abaixo muda em cerca de um minuto."); setTimeout(i.recarregar, 60000); } catch (e: any) { setMsg(e.message); } };
  const lista = (t: string, xs: string[] | undefined) => xs?.length ? <div className="linha-lista"><div className="meio"><div className="titulo">{t} ({xs.length})</div><div className="dado pequeno">{xs.join(" · ")}</div></div></div> : null;
  const hosts = (t: string, xs: string[] | undefined) => xs?.length ? (
    <div className="linha-lista"><div className="meio"><div className="titulo">{t} ({xs.length})</div>
      <div className="lista-hosts">{xs.map((h) => <span key={h} className="dado pequeno" title={descreverNome(h) ?? (temConvencao ? "fora da convenção de nomes: conta como produção" : "")}>{h} <Selo host={h} />{temConvencao && !lerNomeHost(h)?.classe && <span className="selo prd" title="fora da convenção de nomes">PRD?</span>}</span>)}</div>
    </div></div>) : null;
  return (
    <div className="grade">
      {temConvencao && <div className="c12"><LegendaNomes /></div>}
      <Painel titulo="Fontes do inventário" cor={COR.frota} classe="c5">
        {v && <>
          <label className="linha-check"><input type="checkbox" checked disabled /> inventário do pacote <span className="fraco pequeno">(sempre: base da classe; o nome do host confere)</span></label>
          <label className="linha-check"><input type="checkbox" checked={v.fontes.kubeconfig} onChange={(e) => setF({ ...v, fontes: { ...v.fontes, kubeconfig: e.target.checked } })} /> kubeconfigs <span className="fraco pequeno">(nós reais de cada cluster Kubernetes)</span></label>
          <label className="linha-check"><input type="checkbox" checked={v.fontes.ssh_config} onChange={(e) => setF({ ...v, fontes: { ...v.fontes, ssh_config: e.target.checked } })} /> ssh config <span className="fraco pequeno">(hosts que você acessa)</span></label>
          <label className="campo" style={{ marginTop: 8 }}>Arquivo do ssh config<input value={v.ssh_config} onChange={(e) => setF({ ...v, ssh_config: e.target.value })} /></label>
        </>}
        {msg && <div className="aviso">{msg}</div>}
        <div className="botoes">
          <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!f} onClick={salvar}>salvar</button>
          <button className="pilula contorno" onClick={atualizar}>atualizar inventário agora</button>
        </div>
      </Painel>
      <Painel titulo="Última atualização" cor={COR.saude} classe="c7">
        {i.dados?.ultimo ? <>
          <div className="fraco pequeno" style={{ marginBottom: 6 }}>{desde(i.dados.ultimo.feito_em)} · {i.dados.ultimo.total} hosts · {i.dados.ultimo.fonte}</div>
          {r ? <>
            {hosts("Só o kubectl conhece (classe pelo nome do host)", r.doKube)}
            {hosts("Só o ssh config conhece (classe pelo nome do host)", r.doSsh)}
            {lista("Classe do ansible diferente da do nome (ficou produção)", r.nomeDiverge?.map((d: any) => `${d.host}: ansible ${d.ansible === "prod" ? "produção" : "homologação/dev"}, nome ${d.nome === "prod" ? "produção" : "homologação/dev"}`))}
            {lista("Cluster corrigido pelo kubectl", r.clusterCorrigido?.map((d: any) => `${d.host}: ${d.ansible} → ${d.kube}`))}
            {lista("Etiqueta do ssh config diferente do inventário", r.etiquetaDiverge?.map((d: any) => `${d.host}: inventário ${d.inventario}, ssh ${d.ssh}`))}
            {lista("kubectl sem resposta (ficou o que o ansible diz)", r.clustersSemResposta)}
            {!r.doKube?.length && !r.doSsh?.length && !r.clusterCorrigido?.length && !r.etiquetaDiverge?.length && <div className="vazio">As fontes concordam: nada a mais nem divergente.</div>}
          </> : <div className="vazio">Esta atualização é anterior ao relatório. Use "atualizar inventário agora".</div>}
        </> : <div className="vazio">O inventário ainda não rodou.</div>}
      </Painel>
    </div>
  );
}

// ---- histórico ------------------------------------------------------------------------

function AbaHistorico() {
  const h = useDados(() => core("/config/mudancas"), 30000);
  const [msg, setMsg] = useState<string | null>(null);
  const desfazer = async (id: number) => {
    setMsg(null);
    try { const r = await postar("core", `/config/mudancas/${id}/desfazer`); setMsg(`${r.resumo}. Conferência: ${r.conferencia.iguais} de ${r.conferencia.nomes} hosts sem mudança.`); h.recarregar(); }
    catch (e: any) { setMsg(e.message); }
  };
  const ALVO: Record<string, string> = { ssh: "ssh config", kube: "kubeconfigs", inventario: "inventário", atlas: "Atlas", agenda: "agenda", esteira: "esteira" };
  return (
    <Painel titulo="Histórico de mudanças" cor={COR.comms}>
      {msg && <div className="aviso">{msg}</div>}
      {(h.dados ?? []).length ? (h.dados ?? []).map((m: any) => (
        <div key={m.id} className="linha-lista">
          <Lampada estado={m.desfeita_em ? "fila" : "ok"} />
          <div className="meio">
            <div className="titulo">{m.resumo}{m.desfeita_em ? " (desfeita)" : ""}</div>
            <div className="fraco pequeno">{ALVO[m.alvo] ?? m.alvo} · {desde(m.criado_em)}{m.conferencia ? ` · conferido em ${m.conferencia.nomes} hosts` : ""}</div>
            {m.diff && <details><summary className="fraco pequeno">ver linhas</summary><pre className="diff">{m.diff.split("\n").map((l: string, i: number) => <div key={i} className={l.startsWith("+") ? "mais" : l.startsWith("-") ? "menos" : ""}>{l}</div>)}</pre></details>}
          </div>
          {m.pode_desfazer && <button className="pilula contorno" style={{ ["--cor" as any]: COR.alerta }} onClick={() => desfazer(Number(m.id))}>desfazer</button>}
        </div>
      )) : <div className="vazio">Nenhuma mudança feita pela Configuração ainda.</div>}
    </Painel>
  );
}


// ---- Assumir a sessão de uma missão --------------------------------------------------------

const MODOS_ASSUMIR = [
  { id: "herdr", nome: "Herdr", desc: "aba nova no Herdr, no espaço da pasta da missão; se ele estiver fechado, o Atlas abre" },
  { id: "terminal", nome: "Terminal", desc: "janela nova do terminal escolhido" },
  { id: "tmux", nome: "tmux", desc: "janela nova numa sessão tmux" },
  { id: "personalizado", nome: "Comando próprio", desc: "qualquer programa: wezterm cli, zellij, um script seu" },
  { id: "copiar", nome: "Só copiar", desc: "o botão copia o comando e você cola onde quiser" },
];

function PainelAssumir() {
  const a = useDados(() => core("/config/assumir"), 0);
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const v = f ?? a.dados?.atual;
  if (!v) return <Painel titulo="Assumir sessão" cor={COR.missao} classe="c12"><div className="vazio">{a.erro ?? "carregando…"}</div></Painel>;
  const op = a.dados.opcoes;
  const disponivel = (id: string) => id === "herdr" ? op.herdr : id === "tmux" ? op.tmux : true;
  const mudar = (k: string, x: any) => setF({ ...v, [k]: x });
  const enviar = async (rota: string) => {
    setOcupado(true); setMsg(null);
    try { const r = await postar("core", rota, v); setMsg(r.mensagem ?? `Salvo: o botão da missão agora é "${r.rotulo}".`); if (rota.endsWith("assumir")) { setF(null); a.recarregar(); } }
    catch (e: any) { setMsg(e.message); }
    setOcupado(false);
  };
  return (
    <Painel titulo="Assumir sessão" cor={COR.missao} classe="c12">
      <p className="fraco pequeno" style={{ marginTop: 0 }}>Onde o Atlas abre um terminal para você: o botão "assumir" de uma missão e o login dos MCPs na aba Integrações. É uma escolha sua nesta máquina: vale em todos os pacotes, no próximo clique, sem reiniciar.</p>
      <div className="assumir-modos" role="radiogroup" aria-label="Onde assumir a sessão">
        {MODOS_ASSUMIR.map((m) => (
          <label key={m.id} className={`assumir-modo ${v.modo === m.id ? "ativo" : ""} ${disponivel(m.id) ? "" : "indisponivel"}`}>
            <input type="radio" name="modo-assumir" checked={v.modo === m.id} disabled={!disponivel(m.id)} onChange={() => mudar("modo", m.id)} />
            <span className="nome">{m.nome}</span>
            <span className="fraco pequeno">{disponivel(m.id) ? m.desc : "não instalado nesta máquina"}</span>
          </label>
        ))}
      </div>
      {v.modo === "terminal" && <label className="campo" style={{ maxWidth: 420 }}>Terminal
        <select value={v.terminal} onChange={(e) => mudar("terminal", e.target.value)}>
          {op.terminais.map((t: any) => <option key={t.id} value={t.id} disabled={!t.instalado}>{t.nome}{t.instalado ? "" : " (não instalado)"}</option>)}
        </select>
      </label>}
      {v.modo === "tmux" && <label className="campo" style={{ maxWidth: 420 }}>Sessão tmux (criada se não existir)
        <input value={v.tmux_sessao} onChange={(e) => mudar("tmux_sessao", e.target.value)} />
      </label>}
      {v.modo === "personalizado" && <label className="campo">Comando (uma linha; {"{cmd}"} é obrigatório; também {"{cwd}"}, {"{titulo}"}, {"{sessao}"})
        <input value={v.comando} placeholder="wezterm cli spawn --cwd {cwd} -- bash -lc {cmd}" onChange={(e) => mudar("comando", e.target.value)} />
      </label>}
      <div className="botoes" style={{ marginTop: 10, display: "flex", gap: 8 }}>
        <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={ocupado || !f} onClick={() => enviar("/config/assumir")}>salvar</button>
        <button className="pilula contorno" disabled={ocupado} onClick={() => enviar("/config/assumir/testar")}>testar</button>
        {f && <button className="pilula contorno" disabled={ocupado} onClick={() => { setF(null); setMsg(null); }}>descartar</button>}
      </div>
      <p className="fraco pequeno">"Testar" abre o que está escolhido (mesmo sem salvar) com uma mensagem de teste, sem nenhuma sessão de agente.</p>
      {msg && <div className="aviso">{msg}</div>}
    </Painel>
  );
}

// ---- Atlas (atlas.config.yaml) ----------------------------------------------------------

function AbaAtlas() {
  const a = useDados(() => core("/config/atlas"), 0);
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [reiniciando, setReiniciando] = useState(false);
  const v = f ?? a.dados?.arquivo;
  const mudar = (caminho: string[], valor: any) => {
    const n = structuredClone(v);
    let o = n; for (const k of caminho.slice(0, -1)) o = o[k] ??= {};
    o[caminho.at(-1)!] = valor; setF(n);
  };
  const salvar = async () => { setMsg(null); try { await postar("core", "/config/atlas", v); setF(null); a.recarregar(); setMsg("Salvo no atlas.config.yaml."); } catch (e: any) { setMsg(e.message); } };
  const reiniciar = async () => {
    setMsg(null);
    try {
      const r = await postar("core", "/config/atlas/reiniciar"); setReiniciando(true); setMsg(r.aviso);
      for (let i = 0; i < 30; i++) { await new Promise((ok) => setTimeout(ok, 2000)); try { await core("/sobre"); break; } catch { /* ainda subindo */ } }
      setReiniciando(false); a.recarregar(); setMsg("atlas-core de volta, com a configuração nova.");
    } catch (e: any) { setMsg(e.message); setReiniciando(false); }
  };
  if (!v) return <div className="vazio">{a.erro ?? "carregando…"}</div>;
  const perfil = (motor: string, p: string, dica: string) => (
    <label className="campo">{({ rapido: "rápido", forte: "forte", maximo: "máximo" } as any)[p]}
      <input value={v.motores[motor].perfis[p] ?? ""} placeholder={dica} onChange={(e) => mudar(["motores", motor, "perfis", p], e.target.value)} />
    </label>
  );
  return (
    <div className="grade">
      <Painel titulo="Atlas" cor={COR.frota} classe="c7" acoes={<button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!f} onClick={salvar}>salvar</button>}>
        <div className="formulario">
          <label className="campo largo">Operador (quem aprova no portão; aparece nos prompts)
            <input value={v.operador} onChange={(e) => mudar(["operador"], e.target.value)} />
          </label>
          <label className="campo">Motor padrão das missões
            <select value={v.motores.padrao} onChange={(e) => mudar(["motores", "padrao"], e.target.value)}>
              <option value="claude">Claude (Agent SDK)</option><option value="proprio">próprio (multi-provedor)</option>
            </select>
          </label>
          <label className="campo">Missões ao mesmo tempo<input type="number" min={1} max={6} value={v.missoes.simultaneas} onChange={(e) => mudar(["missoes", "simultaneas"], Number(e.target.value))} /></label>
          <label className="campo">Teto de custo por missão (US$)<input type="number" step="0.5" min={0.1} max={50} value={v.missoes.teto_usd} onChange={(e) => mudar(["missoes", "teto_usd"], Number(e.target.value))} /></label>
          <label className="campo">Máximo de turnos por missão<input type="number" min={5} max={200} value={v.missoes.max_turnos} onChange={(e) => mudar(["missoes", "max_turnos"], Number(e.target.value))} /></label>
        </div>
        <h4 className="cfg-sub-titulo" style={{ marginTop: 12 }}>Modelo de cada perfil · Claude</h4>
        <div className="formulario">{perfil("claude", "rapido", "haiku")}{perfil("claude", "forte", "sonnet")}{perfil("claude", "maximo", "opus")}</div>
        <h4 className="cfg-sub-titulo" style={{ marginTop: 12 }}>Modelo de cada perfil · motor próprio</h4>
        <div className="formulario">{perfil("proprio", "rapido", "ex.: id do modelo no Bedrock")}{perfil("proprio", "forte", "")}{perfil("proprio", "maximo", "")}</div>
        <p className="fraco pequeno">Custo é só acompanhamento; o teto existe como trava contra agente em loop. Os papéis pedem um perfil (rápido, forte, máximo) e cada motor diz qual modelo atende.</p>
        {msg && <div className="aviso">{msg}</div>}
      </Painel>
      <Painel titulo="Vale quando" cor={COR.saude} classe="c5">
        {a.dados?.pendente ? <>
          <p>O arquivo tem mudanças que o atlas-core ainda não está usando: ele lê a configuração ao subir.</p>
          {a.dados.em_andamento ? <div className="aviso">Há {a.dados.em_andamento} missão(ões) na fila, rodando ou aguardando você. Reinicie depois que terminarem.</div> : null}
          <div className="botoes"><button className="pilula" style={{ ["--cor" as any]: COR.frota }} disabled={!!a.dados.em_andamento || reiniciando} onClick={reiniciar}>{reiniciando ? "reiniciando…" : "reiniciar o atlas-core agora"}</button></div>
        </> : <p className="fraco">O atlas-core está usando exatamente o que está no arquivo.</p>}
        <p className="fraco pequeno">Valendo agora: operador {a.dados?.valendo.operador} · motor {a.dados?.valendo.motores.padrao} · {a.dados?.valendo.missoes.simultaneas} missões · teto US$ {a.dados?.valendo.missoes.teto_usd}.</p>
      </Painel>
      <PainelAssumir />
      <PainelAutomatico />
      {/* Aparência (plano 12): o seletor de tema; o interruptor "movimento" entra pelo extra. */}
      <SeletorTema extra={<InterruptorMovimento />} />
    </div>
  );
}

/**
 * Aprovação automática fora de produção: só vale em missão com autonomia "automático fora de produção",
 * só em host não produtivo do inventário (não protegido), e só para o que está aqui. Produção, host
 * protegido ou desconhecido e escritas no GitLab, GitOps ou Vault sempre pedem.
 */
function PainelAutomatico() {
  const a = useDados(() => core("/config/automatico"), 0);
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState<{ erro?: boolean; texto: string } | null>(null);
  const v = f ?? (a.dados?.atual ? { ...a.dados.atual, texto: a.dados.atual.comandos.join("\n") } : null);
  if (!v) return <Painel titulo="Aprovação automática fora de produção" cor={COR.missao} classe="c12"><div className="vazio">{a.erro ?? "carregando…"}</div></Painel>;
  const salvar = async () => {
    setMsg(null);
    try { await postar("core", "/config/automatico", { ligado: v.ligado, catalogo: v.catalogo, comandos: v.texto }); bipe("janela"); setF(null); a.recarregar(); setMsg({ texto: "Salvo. Vale para a próxima decisão do portão, sem reiniciar." }); }
    catch (e: any) { setMsg({ erro: true, texto: e.message }); }
  };
  return (
    <Painel titulo="Aprovação automática fora de produção" cor={COR.missao} classe="c12">
      <p className="fraco pequeno" style={{ marginTop: 0 }}>
        {t("configuracao.automatico.vale")} <b>não produtivo</b> do inventário que não esteja protegido.
        Produção, host protegido ou fora do inventário e as escritas no GitLab, no GitOps e no Vault <b>sempre pedem</b> a sua aprovação.
        Toda aprovação automática fica registrada na missão, com a regra usada.
      </p>
      <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0" }}>
        <input type="checkbox" checked={v.ligado} onChange={(e) => setF({ ...v, ligado: e.target.checked })} style={{ width: "auto" }} />
        <b>ligada</b> <span className="fraco pequeno">{v.ligado ? "as missões com essa autonomia aprovam sozinhas o que está abaixo" : "desligada: tudo pede, como em \"propor ações\""}</span>
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "6px 0" }}>
        <input type="checkbox" checked={v.catalogo} onChange={(e) => setF({ ...v, catalogo: e.target.checked })} style={{ width: "auto" }} />
        ações do catálogo fechado (já recusam produção por conta própria) e o primeiro acesso de leitura a um host não produtivo
      </label>
      <label className="campo" style={{ marginTop: 6 }}>Comandos aceitos sem pedir (uma regra por linha; cada uma começa com ^ e termina com $, sem .* nem .+)
        <textarea rows={Math.max(5, v.texto.split("\n").length + 1)} value={v.texto} onChange={(e) => setF({ ...v, texto: e.target.value })} spellCheck={false} style={{ fontFamily: "var(--dado)" }} />
      </label>
      <div className="fraco pequeno">Comando com encadeamento (<code>;</code> <code>&amp;&amp;</code> <code>|</code> <code>$(…)</code>) ou redirecionamento nunca é automático, mesmo que bata numa regra.</div>
      <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
        <button className="pilula" style={{ ["--cor" as any]: COR.missao }} disabled={!f} onClick={salvar}>salvar</button>
        {f && <button className="pilula contorno" onClick={() => { setF(null); setMsg(null); }}>descartar</button>}
        {msg && <span className="pequeno" style={{ color: msg.erro ? "var(--alerta)" : "var(--ok)" }}>{msg.texto}</span>}
      </div>
    </Painel>
  );
}

// ---- Estações (agenda) ------------------------------------------------------------------

const PRESETS = [
  { nome: "a cada 15 min", v: ["*:0/15"] }, { nome: "a cada 30 min", v: ["*:0/30"] }, { nome: "de hora em hora", v: ["hourly"] },
  { nome: "dias úteis às 07:30", v: ["Mon..Fri 07:30"] }, { nome: "todo dia às 06:45", v: ["*-*-* 06:45"] },
];

function LinhaEstacao({ e, aoMudar }: { e: any; aoMudar: () => void }) {
  const [texto, setTexto] = useState(e.atual.join("\n"));
  const [msg, setMsg] = useState<string | null>(null);
  const salvar = async (agenda: string[]) => {
    setMsg(null);
    try { await postar("core", `/config/estacoes/${e.id}/agenda`, { agenda }); setMsg("agenda salva"); aoMudar(); } catch (x: any) { setMsg(x.message); }
  };
  const padrao = async () => { try { await postar("core", `/config/estacoes/${e.id}/padrao`); setTexto(e.padrao.join("\n")); setMsg("voltou ao padrão"); aoMudar(); } catch (x: any) { setMsg(x.message); } };
  return (
    <div className="linha-lista">
      <Lampada estado={e.ativa ? "ok" : "fila"} titulo={e.ativa ? "agenda ligada" : "pausada"} />
      <div className="meio">
        <div className="titulo">{e.nome} {e.personalizada && <span className="selo hml">agenda própria</span>}</div>
        <div className="fraco pequeno">{e.funcao} · {e.ativa ? `próxima ${desde(e.proxima)}` : "pausada (mudar a agenda não religa)"} · padrão: {e.padrao.join(" e ")}</div>
        <div className="botoes">
          <select value="" onChange={(x) => { const p = PRESETS.find((y) => y.nome === x.target.value); if (p) setTexto(p.v.join("\n")); }} aria-label={`atalhos de agenda para ${e.nome}`}>
            <option value="">atalhos…</option>{PRESETS.map((p) => <option key={p.nome}>{p.nome}</option>)}
          </select>
          <textarea rows={Math.max(1, texto.split("\n").length)} value={texto} onChange={(x) => setTexto(x.target.value)} aria-label={`agenda de ${e.nome}, uma expressão por linha`} style={{ flex: 2, minWidth: 220, fontFamily: "var(--dado)" }} />
          <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={texto.trim() === e.atual.join("\n")} onClick={() => salvar(texto.split("\n").map((x) => x.trim()).filter(Boolean))}>salvar</button>
          {e.personalizada && <button className="pilula contorno" onClick={padrao}>voltar ao padrão</button>}
        </div>
        {msg && <div className="pequeno">{msg}</div>}
      </div>
    </div>
  );
}

function AbaEstacoes() {
  const es = useDados(() => core("/config/estacoes"), 0);
  return (
    <Painel titulo={t("configuracao.agenda.titulo")} cor={COR.frota}>
      <p className="fraco pequeno">Uma expressão do systemd por linha (ex.: <span className="dado">*:0/15</span>, <span className="dado">Mon..Fri 07:50</span>). A unit original não muda: a agenda nova vai num arquivo à parte, que "voltar ao padrão" apaga. {t("configuracao.agenda.pausada")}</p>
      {es.erro && <div className="aviso erro">{es.erro}</div>}
      {(es.dados ?? []).map((e: any) => <LinhaEstacao key={e.id + e.atual.join()} e={e} aoMudar={es.recarregar} />)}
    </Painel>
  );
}

// ---- estação ----------------------------------------------------------------------------


export function Configuracao({ filtroCluster, aba: abaInicial }: { filtroCluster: string | null; aba?: string | null }) {
  // Atrás da entrada única: Pacotes e Contas são só do administrador.
  const eu = useDados<any>(() => BASE ? fetch("/entrada/eu").then((r) => r.ok ? r.json() : null) : Promise.resolve(null), 0);
  const s = useDados<any>(() => sobre(), 0);
  const admin = !BASE || eu.dados?.papel === "admin";
  const abas = abasVisiveis({ recursos: s.dados?.recursos ?? [], admin, entrada: !!BASE });
  const [escolhida, setAba] = useState<string | null>(abaInicial ?? null);
  const aba = escolhida && abas.some((a) => a.id === escolhida) ? escolhida : abas[0]?.id ?? "atlas";
  // No celular as abas rolam de lado numa linha só: a escolhida fica sempre à vista.
  const lista = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const l = lista.current, b = l?.querySelector<HTMLElement>(".ativa");
    if (l && b && l.scrollWidth > l.clientWidth) l.scrollTo({ left: b.offsetLeft - (l.clientWidth - b.offsetWidth) / 2 });
  }, [aba, abas.length]);
  return (
    <div className="cfg-raiz">
      <div ref={lista} className="cfg-abas" role="tablist" aria-label="Configuração">
        {abas.map((a) => <button key={a.id} role="tab" aria-selected={aba === a.id} className={aba === a.id ? "ativa" : ""} onClick={() => { if (a.id !== aba) bipe("aba"); setAba(a.id); }}>{a.nome}</button>)}
      </div>
      <div key={aba} className="troca-aba">
        {aba === "ssh" && <AbaSsh filtroCluster={filtroCluster} />}
        {aba === "kube" && <AbaKube />}
        {aba === "inventario" && <AbaInventario />}
        {aba === "squads" && <AbaSquads />}
        {aba === "repositorios" && <AbaRepositorios />}
        {aba === "pacotes" && admin && <AbaPacotes />}
        {aba === "contas" && admin && <AbaContas />}
        {aba === "terminais" && <AbaTerminais />}
        {aba === "integracoes" && admin && <AbaIntegracoes />}
        {aba === "atlas" && <AbaAtlas />}
        {aba === "estacoes" && <AbaEstacoes />}
        {aba === "historico" && <AbaHistorico />}
      </div>
    </div>
  );
}
