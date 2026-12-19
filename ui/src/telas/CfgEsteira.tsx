/**
 * Configuração · Esteira: squads que o operador apoia (com o grupo do GitLab ou a org do GitHub)
 * e os repositórios dele com papel (ansible, terraform, gitops). Toda gravação confere o caminho
 * no provedor antes, só leitura; quem grava é o atlas-core.
 */
import { useState } from "react";
import { core, postar, useDados } from "../api.ts";
import { Painel, COR, Tabela } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { bipe } from "../som.ts";

type Provedor = { id: string; tipo: "gitlab" | "github"; nome: string; web: string };
type Origem = { id: number; provedor: string; tipo: string; caminho: string; incluir_subgrupos: boolean };
type Squad = { id: number; nome: string; descricao: string | null; ativo: boolean; origens: Origem[] };
type Repo = { id: number; provedor: string; caminho: string; papel: string; descricao: string | null; ramo_padrao: string | null; url: string | null; vigiar: boolean };
type Cadastro = { provedores: Provedor[]; papeis: Record<string, string>; squads: Squad[]; repositorios: Repo[] };

const useCadastro = () => useDados<Cadastro>(() => core("/config/esteira"), 0);
const urlOrigem = (p: Provedor | undefined, caminho: string) => p ? `${p.web.replace(/\/+$/, "")}/${p.tipo === "gitlab" ? "groups/" : ""}${caminho}` : null;

/** Botão de remover em dois cliques (sem diálogo do navegador). */
function Remover({ aoConfirmar, rotulo = "remover" }: { aoConfirmar: () => Promise<void>; rotulo?: string }) {
  const [armado, setArmado] = useState(false);
  return armado
    ? <span className="botoes-inline"><button className="pilula" style={{ ["--cor" as any]: COR.alerta }} onClick={() => { setArmado(false); void aoConfirmar(); }}>confirmar</button><button className="pilula contorno" onClick={() => setArmado(false)}>cancelar</button></span>
    : <button className="pilula contorno" onClick={() => setArmado(true)}>{rotulo}</button>;
}

function SemProvedor() {
  return <div className="vazio">Nenhum GitLab ou GitHub declarado pelo pacote. A esteira precisa de ao menos um provedor com token.</div>;
}

// ---- squads -------------------------------------------------------------------------------

function NovaOrigem({ squad, provedores, aoMudar }: { squad: Squad; provedores: Provedor[]; aoMudar: () => void }) {
  const [provedor, setProvedor] = useState(provedores[0]?.id ?? "");
  const [caminho, setCaminho] = useState("");
  const [previa, setPrevia] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const p = provedores.find((x) => x.id === provedor);
  const conferir = async () => {
    setMsg(null); setPrevia(null); setOcupado(true);
    try { setPrevia(await postar("core", "/config/esteira/origens/previa", { provedor, caminho })); } catch (e: any) { setMsg(e.message); }
    setOcupado(false);
  };
  const adicionar = async () => {
    setMsg(null); setOcupado(true);
    try { await postar("core", `/config/esteira/squads/${squad.id}/origens`, { provedor, caminho }); bipe("concluida"); setCaminho(""); setPrevia(null); aoMudar(); }
    catch (e: any) { setMsg(e.message); }
    setOcupado(false);
  };
  return (
    <div className="esteira-nova">
      <div className="formulario">
        {provedores.length > 1 && <label className="campo">Onde
          <select value={provedor} onChange={(e) => { setProvedor(e.target.value); setPrevia(null); }}>{provedores.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>
        </label>}
        <label className="campo largo">{p?.tipo === "github" ? "Org do GitHub" : "Grupo do GitLab"} (caminho ou URL)
          <input value={caminho} placeholder={p?.tipo === "github" ? "minha-org" : "time-a ou time-a/backend"} onChange={(e) => { setCaminho(e.target.value); setPrevia(null); }} onKeyDown={(e) => { if (e.key === "Enter" && caminho.trim()) void conferir(); }} />
        </label>
      </div>
      {previa && <p className="esteira-previa">Achei <b>{previa.lida.nome}</b> em {p?.nome}: {previa.lida.projetos == null ? "muitos projetos" : `${previa.lida.projetos} projeto${previa.lida.projetos === 1 ? "" : "s"}`}{previa.tipo === "grupo" ? ", contando subgrupos" : ""}.</p>}
      {msg && <div className="aviso erro">{msg}</div>}
      <div className="botoes">
        {!previa
          ? <button className="pilula contorno" disabled={!caminho.trim() || ocupado} onClick={conferir}>{ocupado ? "conferindo…" : "conferir"}</button>
          : <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={ocupado} onClick={adicionar}>adicionar à squad</button>}
      </div>
    </div>
  );
}

function CartaoSquad({ s, provedores, aoMudar }: { s: Squad; provedores: Provedor[]; aoMudar: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const nomeProv = (id: string) => provedores.find((p) => p.id === id);
  const pausar = async () => { try { await postar("core", `/config/esteira/squads/${s.id}`, { nome: s.nome, descricao: s.descricao, ativo: !s.ativo }); aoMudar(); } catch (e: any) { setMsg(e.message); } };
  return (
    <Painel titulo={s.nome} cor={s.ativo ? COR.comms : COR.frota} classe={`c6 ${s.ativo ? "" : "apagada"}`}
      acoes={<span className="botoes-inline">
        <button className="pilula contorno" onClick={pausar}>{s.ativo ? "pausar" : "reativar"}</button>
        <Remover aoConfirmar={async () => { try { await postar("core", `/config/esteira/squads/${s.id}/remover`); aoMudar(); } catch (e: any) { setMsg(e.message); } }} />
      </span>}>
      {s.descricao && <p className="fraco">{s.descricao}</p>}
      {!s.ativo && <p className="fraco pequeno">Pausada: fica fora do mapa das missões e do vigia.</p>}
      <ul className="lista esteira-origens">
        {s.origens.map((o) => {
          const p = nomeProv(o.provedor); const url = urlOrigem(p, o.caminho);
          return (
            <li key={o.id} className="linha-lista">
              <span className="selo">{o.tipo === "org" ? "org" : "grupo"}</span>
              {url ? <a className="dado" href={url} target="_blank" rel="noreferrer">{o.caminho}</a> : <span className="dado">{o.caminho}</span>}
              <span className="fraco pequeno">{p?.nome ?? o.provedor}</span>
              <span className="empurra"><Remover rotulo="tirar" aoConfirmar={async () => { try { await postar("core", `/config/esteira/origens/${o.id}/remover`); aoMudar(); } catch (e: any) { setMsg(e.message); } }} /></span>
            </li>
          );
        })}
        {!s.origens.length && <li className="fraco pequeno">Sem origem ainda: adicione o grupo do GitLab ou a org do GitHub da squad.</li>}
      </ul>
      {msg && <div className="aviso erro">{msg}</div>}
      <NovaOrigem squad={s} provedores={provedores} aoMudar={aoMudar} />
    </Painel>
  );
}

function NovaSquad({ aoMudar }: { aoMudar: () => void }) {
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const criar = async () => {
    setMsg(null);
    try { await postar("core", "/config/esteira/squads", { nome, descricao }); bipe("concluida"); setNome(""); setDescricao(""); aoMudar(); } catch (e: any) { setMsg(e.message); }
  };
  return (
    <Painel titulo="Nova squad" cor={COR.saude} classe="c6">
      <div className="formulario">
        <label className="campo">Nome<input value={nome} placeholder="Produto A" onChange={(e) => setNome(e.target.value)} /></label>
        <label className="campo largo">O que você apoia nela (opcional)<input value={descricao} placeholder="esteira .NET, deploy no Kubernetes" onChange={(e) => setDescricao(e.target.value)} /></label>
      </div>
      {msg && <div className="aviso erro">{msg}</div>}
      <div className="botoes"><button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={nome.trim().length < 2} onClick={criar}>criar squad</button></div>
    </Painel>
  );
}

function ConfigIA() {
  const c = useDados<any>(() => core("/config/esteira/ia"), 0);
  const [f, setF] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const v = f ?? c.dados?.atual;
  if (!v) return null;
  const salvar = async () => { setMsg(null); try { await postar("core", "/config/esteira/ia", v); setF(null); c.recarregar(); setMsg("Salvo. Vale na próxima rodada do vigia e no próximo clique."); } catch (e: any) { setMsg(e.message); } };
  return (
    <Painel titulo="Análise por IA das falhas" cor={COR.saude} classe="c12" acoes={<button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!f} onClick={salvar}>salvar</button>}>
      <p className="fraco pequeno">Toda falha passa pela triagem grátis (regras sobre o log). A IA roda sozinha só na 1ª vez de cada falha (mesmo projeto, job e assinatura) que não seja de infra reconhecida; a repetição reaproveita a análise. O resto, pelo botão "analisar com IA" na Esteira. Gasto de hoje: US$ {Number(c.dados?.gasto_hoje ?? 0).toFixed(2)}.</p>
      <div className="formulario">
        <label className="campo"><span><input type="checkbox" checked={v.ia_automatica} onChange={(e) => setF({ ...v, ia_automatica: e.target.checked })} /> análise automática na 1ª vez</span></label>
        <label className="campo">Teto por dia (US$)<input type="number" step="0.5" min={0} max={50} value={v.teto_diario_usd} onChange={(e) => setF({ ...v, teto_diario_usd: Number(e.target.value) })} /></label>
        <label className="campo">Teto por análise (US$)<input type="number" step="0.05" min={0.02} max={2} value={v.teto_por_analise_usd} onChange={(e) => setF({ ...v, teto_por_analise_usd: Number(e.target.value) })} /></label>
      </div>
      {msg && <div className="aviso">{msg}</div>}
    </Painel>
  );
}

export function AbaSquads() {
  const c = useCadastro();
  if (!c.dados) return <div className="vazio">{c.erro ?? "carregando…"}</div>;
  if (!c.dados.provedores.length) return <SemProvedor />;
  return (
    <div className="grade">
      <Painel titulo="Squads que você apoia" cor={COR.comms} classe="c12">
        <p className="fraco pequeno">Cada squad aponta para o grupo do GitLab ou a org do GitHub onde ficam os projetos dela. {t("cfg-esteira.squad.alcance")} Nada é escrito no GitLab ou no GitHub: só confiro o caminho.</p>
      </Painel>
      {c.dados.squads.map((s) => <CartaoSquad key={s.id} s={s} provedores={c.dados!.provedores} aoMudar={c.recarregar} />)}
      <NovaSquad aoMudar={c.recarregar} />
      <ConfigIA />
    </div>
  );
}

// ---- repositórios com papel ----------------------------------------------------------------

function LinhaRepo({ r, papeis, provedores, aoMudar }: { r: Repo; papeis: Record<string, string>; provedores: Provedor[]; aoMudar: () => void }) {
  const [ed, setEd] = useState<{ papel: string; descricao: string; vigiar: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const salvar = async () => { setMsg(null); try { await postar("core", `/config/esteira/repositorios/${r.id}`, ed); setEd(null); aoMudar(); } catch (e: any) { setMsg(e.message); } };
  const v = ed ?? { papel: r.papel, descricao: r.descricao ?? "", vigiar: r.vigiar };
  return (
    <tr className={r.vigiar ? "" : "apagada"}>
      <td>{ed ? <select value={v.papel} onChange={(e) => setEd({ ...v, papel: e.target.value })}>{Object.entries(papeis).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select> : <span className={`selo papel-${r.papel}`}>{papeis[r.papel] ?? r.papel}</span>}</td>
      <td>{r.url ? <a className="dado" href={r.url} target="_blank" rel="noreferrer">{r.caminho}</a> : <span className="dado">{r.caminho}</span>}<div className="fraco pequeno">{provedores.find((p) => p.id === r.provedor)?.nome ?? r.provedor}{r.ramo_padrao ? ` · ramo ${r.ramo_padrao}` : ""}</div></td>
      <td>{ed ? <input value={v.descricao} onChange={(e) => setEd({ ...v, descricao: e.target.value })} /> : <span className="pequeno">{r.descricao ?? <span className="fraco">sem descrição</span>}</span>}{msg && <div className="aviso erro">{msg}</div>}</td>
      <td><input type="checkbox" checked={v.vigiar} aria-label={`vigiar pipelines de ${r.caminho}`} disabled={!ed} onChange={(e) => setEd({ ...v, vigiar: e.target.checked })} /></td>
      <td className="botoes-inline">
        {ed ? <><button className="pilula" style={{ ["--cor" as any]: COR.saude }} onClick={salvar}>salvar</button><button className="pilula contorno" onClick={() => { setEd(null); setMsg(null); }}>cancelar</button></>
          : <><button className="pilula contorno" onClick={() => setEd(v)}>editar</button><Remover aoConfirmar={async () => { try { await postar("core", `/config/esteira/repositorios/${r.id}/remover`); aoMudar(); } catch (e: any) { setMsg(e.message); } }} /></>}
      </td>
    </tr>
  );
}

function NovoRepo({ papeis, provedores, aoMudar }: { papeis: Record<string, string>; provedores: Provedor[]; aoMudar: () => void }) {
  const [f, setF] = useState({ provedor: provedores[0]?.id ?? "", caminho: "", papel: "configuracao", descricao: "", vigiar: true });
  const [previa, setPrevia] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const p = provedores.find((x) => x.id === f.provedor);
  const mudar = (x: Partial<typeof f>) => { setF({ ...f, ...x }); if ("caminho" in x || "provedor" in x) setPrevia(null); };
  const conferir = async () => {
    setMsg(null); setOcupado(true);
    try { setPrevia(await postar("core", "/config/esteira/repositorios/previa", { provedor: f.provedor, caminho: f.caminho })); } catch (e: any) { setMsg(e.message); }
    setOcupado(false);
  };
  const salvar = async () => {
    setMsg(null); setOcupado(true);
    try { await postar("core", "/config/esteira/repositorios", f); bipe("concluida"); setF({ ...f, caminho: "", descricao: "" }); setPrevia(null); aoMudar(); } catch (e: any) { setMsg(e.message); }
    setOcupado(false);
  };
  return (
    <Painel titulo="Adicionar repositório" cor={COR.saude} classe="c12">
      <div className="formulario">
        {provedores.length > 1 && <label className="campo">Onde
          <select value={f.provedor} onChange={(e) => mudar({ provedor: e.target.value })}>{provedores.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select>
        </label>}
        <label className="campo largo">Repositório (caminho ou URL)
          <input value={f.caminho} placeholder={p?.tipo === "github" ? "minha-org/terraform-infra" : "infra/iac/inventario"} onChange={(e) => mudar({ caminho: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && f.caminho.trim()) void conferir(); }} />
        </label>
        <label className="campo">Papel
          <select value={f.papel} onChange={(e) => mudar({ papel: e.target.value })}>{Object.entries(papeis).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        </label>
        <label className="campo largo">{t("cfg-esteira.repo.para-que")}{f.papel === "outro" ? "" : " · opcional"}
          <input value={f.descricao} placeholder="roles e playbooks dos hosts Linux do banco; inventário por ambiente" onChange={(e) => mudar({ descricao: e.target.value })} />
        </label>
        <label className="campo"><span><input type="checkbox" checked={f.vigiar} onChange={(e) => mudar({ vigiar: e.target.checked })} /> vigiar as pipelines</span></label>
      </div>
      {previa && <p className="esteira-previa">Achei <a className="dado" href={previa.lido.url} target="_blank" rel="noreferrer">{previa.caminho}</a>{previa.lido.ramo_padrao ? `, ramo padrão ${previa.lido.ramo_padrao}` : ""}{previa.lido.arquivado ? ". Atenção: está arquivado" : ""}{previa.lido.descricao ? `. "${previa.lido.descricao}"` : ""}.</p>}
      {msg && <div className="aviso erro">{msg}</div>}
      <div className="botoes">
        {!previa
          ? <button className="pilula contorno" disabled={!f.caminho.trim() || ocupado} onClick={conferir}>{ocupado ? "conferindo…" : "conferir"}</button>
          : <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={ocupado || (f.papel === "outro" && !f.descricao.trim())} onClick={salvar}>salvar repositório</button>}
      </div>
    </Painel>
  );
}

export function AbaRepositorios() {
  const c = useCadastro();
  if (!c.dados) return <div className="vazio">{c.erro ?? "carregando…"}</div>;
  if (!c.dados.provedores.length) return <SemProvedor />;
  const { papeis, provedores, repositorios } = c.dados;
  return (
    <div className="grade">
      <Painel titulo="Seus repositórios de infra" cor={COR.comms} classe="c12">
        <p className="fraco pequeno">{t("cfg-esteira.repo.explica")} onde olhar quando algo quebra e em qual repositório propor a correção (sempre por MR, que você aprova e mescla).</p>
        {repositorios.length ? (
          <Tabela rotulo="Repositórios de infra">
            <thead><tr><th>papel</th><th>repositório</th><th>para que serve</th><th>vigiar</th><th></th></tr></thead>
            <tbody>{repositorios.map((r) => <LinhaRepo key={r.id} r={r} papeis={papeis} provedores={provedores} aoMudar={c.recarregar} />)}</tbody>
          </Tabela>
        ) : <div className="vazio">Nenhum repositório ainda. Comece pelo seu ansible ou terraform.</div>}
      </Painel>
      <NovoRepo papeis={papeis} provedores={provedores} aoMudar={c.recarregar} />
    </div>
  );
}
