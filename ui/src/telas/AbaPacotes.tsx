/**
 * Configuração › Pacotes: os pacotes desta máquina, o pacote desta Ponte (nome, descrição, CLIs) e o
 * registro de uma pasta nova. Ativar pede ao Atlas o provisionador do pacote, que cria o banco e o
 * usuário do Postgres dele e liga os serviços; a Ponte só acompanha.
 */
import { useEffect, useState } from "react";
import { core, postar, useDados, BASE } from "../api.ts";

/** Endereço do pacote para o operador: pela entrada única (caminho) ou pela porta. */
const enderecoDe = (id: string, url: string) => BASE ? `${location.origin}/${id}/` : url;
import { Painel, COR, Tabela } from "../pecas.tsx";
import { t } from "../vocabulario.ts";
import { textoDoEstado, passosDaAtivacao, acompanhamentoTerminou } from "../pacotes-logica.ts";


function EstePacote({ pacote }: { pacote: any }) {
  const atual = useDados<any>(() => core("/config/pacote"), 0);
  const [f, setF] = useState<{ nome: string; descricao: string; clis: string[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const base = { nome: atual.dados?.nome ?? pacote.nome, descricao: atual.dados?.descricao ?? "", clis: atual.dados?.clis ?? [] };
  const v = f ?? base;
  const salvar = async () => {
    setMsg(null);
    try { const r = await postar("core", "/config/pacote", v); setF(null); setMsg(r.aviso); } catch (e: any) { setMsg(e.message); }
  };
  return (
    <Painel titulo={`Este pacote · ${pacote.nome}`} cor={COR.frota} classe="c6"
      acoes={<button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={!f} onClick={salvar}>salvar</button>}>
      <div className="formulario">
        <label className="campo largo">Nome<input value={v.nome} onChange={(e) => setF({ ...v, nome: e.target.value })} /></label>
        <label className="campo largo">Descrição (para que serve este pacote)<input value={v.descricao} onChange={(e) => setF({ ...v, descricao: e.target.value })} /></label>
        <div className="campo largo pequeno">Comandos e arquivos: os agentes usam o terminal e as ferramentas do harness (Claude Code), com as regras de permissão da pasta em <code>.claude/settings.json</code> (da equipe) e <code>.claude/settings.local.json</code> (suas). {t("aba-pacotes.permissao")}</div>
      </div>
      <p className="fraco pequeno">Grava em {pacote.pasta}/.atlas/pacote.yaml. A classificação das ferramentas de cada integração (leitura ou escrita) continua no próprio arquivo.</p>
      {msg && <p className="pequeno">{msg}</p>}
    </Painel>
  );
}

function RegistrarPasta({ aoAtivar }: { aoAtivar: (id: string, desde: string) => void }) {
  const [pasta, setPasta] = useState("");
  const [s, setS] = useState<any>(null);
  const [yaml, setYaml] = useState("");
  const [substituir, setSubstituir] = useState(false);
  const [registrado, setRegistrado] = useState<any>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ler = async () => {
    setMsg(null); setS(null); setRegistrado(null);
    try { const r = await postar("core", "/config/pacotes/sugerir", { pasta: pasta.trim() }); setS(r); setYaml(r.sugestao.yaml); setSubstituir(false); }
    catch (e: any) { setMsg(e.message); }
  };
  const registrar = async () => {
    setMsg(null);
    try {
      const r = await postar("core", "/config/pacotes", { pasta: pasta.trim(), nome: s.sugestao.nome, id: s.pacote.id, yaml, substituir });
      setRegistrado(r.pacote);
    } catch (e: any) { setMsg(e.message); }
  };
  const ativar = async () => {
    setMsg(null); setOcupado(true);
    const desde = new Date().toISOString();
    try { const r = await postar("core", `/config/pacotes/${registrado.id}/ativar`); setMsg(r.aviso); aoAtivar(registrado.id, desde); }
    catch (e: any) { setMsg(e.message); }
    finally { setOcupado(false); }
  };
  return (
    <Painel titulo="Registrar uma pasta como pacote" cor={COR.saude} classe="c6">
      <div className="formulario">
        <label className="campo largo">Pasta do pacote (caminho completo; o Atlas lê o que já existe nela)
          <input value={pasta} placeholder="/home/voce/Work/cliente" onChange={(e) => setPasta(e.target.value)} />
        </label>
      </div>
      <button className="pilula" disabled={!pasta.trim()} onClick={ler}>ler a pasta</button>
      {s && !registrado && (
        <div>
          <p className="pequeno">Pacote <b>{s.sugestao.nome}</b> (id {s.pacote.id}), endereço {enderecoDe(s.pacote.id, `http://127.0.0.1:${s.pacote.porta_web}/`)}.
            {" "}Integrações encontradas: {s.sugestao.integracoes.length ? s.sugestao.integracoes.join(", ") : "nenhuma (sem .mcp.json)"}.
            {" "}CLIs: {s.sugestao.clis.length ? s.sugestao.clis.join(", ") : "nenhuma declarada"}.</p>
          {s.sugestao.avisos.map((a: string) => <p key={a} className="pequeno fraco">⚠ {a}</p>)}
          <label className="campo largo">.atlas/pacote.yaml proposto (você pode ajustar antes de registrar)
            <textarea rows={8} value={yaml} onChange={(e) => setYaml(e.target.value)} />
          </label>
          {s.sugestao.existente && (
            <label className="pequeno"><input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} /> a pasta já tem um pacote.yaml: substituir pelo texto acima</label>
          )}
          <div><button className="pilula" style={{ ["--cor" as any]: COR.saude }} onClick={registrar}>registrar</button></div>
        </div>
      )}
      {registrado && (
        <div className="cartao-confirmacao">
          <p><b>Pacote {registrado.nome} registrado.</b> Ao ativar, o Atlas vai:</p>
          <ol className="pequeno">{passosDaAtivacao(registrado, enderecoDe(registrado.id, registrado.url)).map((t) => <li key={t}>{t}</li>)}</ol>
          <button className="pilula" style={{ ["--cor" as any]: COR.saude }} disabled={ocupado} onClick={ativar}>ativar</button>
        </div>
      )}
      {msg && <p className="pequeno">{msg}</p>}
    </Painel>
  );
}

export function AbaPacotes() {
  const [vigiar, setVigiar] = useState<{ id: string; desde: string } | null>(null);
  const l = useDados<any>(() => core("/config/pacotes"), vigiar ? 2000 : 0, [!!vigiar]);
  const pacotes: any[] = l.dados?.pacotes ?? [];
  // Acompanha a ativação a cada 2 s até a tentativa nova ficar no ar ou falhar.
  useEffect(() => {
    const p = vigiar && pacotes.find((x) => x.id === vigiar.id);
    if (p && acompanhamentoTerminou(p, vigiar.desde)) setVigiar(null);
  }, [vigiar, l.dados]);
  const atual = pacotes.find((p) => p.atual);
  return (
    <div className="grade">
      <Painel titulo="Pacotes desta máquina" cor={COR.frota} classe="c12">
        {pacotes.length ? (
          <Tabela rotulo="Pacotes desta máquina">
            <thead><tr><th>pacote</th><th>pasta</th><th>endereço</th><th>estado</th></tr></thead>
            <tbody>{pacotes.map((p) => (
              <tr key={p.id}>
                <td>{p.nome}{p.atual ? ` (${t("aba-pacotes.esta")})` : ""}</td>
                <td className="pequeno">{p.pasta}</td>
                <td>{p.atual ? <span className="fraco">aqui</span> : <a href={enderecoDe(p.id, p.url)}>{enderecoDe(p.id, p.url)}</a>}</td>
                <td>{textoDoEstado(p)}</td>
              </tr>
            ))}</tbody>
          </Tabela>
        ) : <div className="vazio">{l.erro ?? "Nenhum pacote no registro desta máquina."}</div>}
        <p className="fraco pequeno">{t("aba-pacotes.isolado")}</p>
      </Painel>
      {atual && <EstePacote pacote={atual} />}
      <RegistrarPasta aoAtivar={(id, desde) => setVigiar({ id, desde })} />
    </div>
  );
}
