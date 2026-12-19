/**
 * Contas da entrada única (só o administrador vê esta aba). Cria conta, define papel e pacotes,
 * troca a senha e desativa. Quem faz é a entrada; a Ponte só pede. Trocar a senha ou desativar
 * derruba as sessões abertas daquela conta.
 */
import { useState } from "react";
import { useDados } from "../api.ts";
import { Painel, COR, Tabela } from "../pecas.tsx";

async function entrada(rota: string, dados?: unknown) {
  const r = await fetch(rota, dados === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(dados) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? `erro ${r.status}`);
  return j;
}

interface Conta { nome: string; papel: "admin" | "operador"; pacotes: string[]; ativa: boolean }

export function AbaContas() {
  const [versao, setVersao] = useState(0);
  const c = useDados<any>(() => entrada("/entrada/contas"), 0, [versao]);
  const p = useDados<any>(() => entrada("/entrada/pacotes"), 0);
  const [msg, setMsg] = useState("");
  const [nova, setNova] = useState({ nome: "", senha: "", papel: "operador", pacotes: [] as string[] });
  const pacotes: { id: string; nome: string }[] = p.dados?.pacotes ?? [];
  const contas: Conta[] = c.dados?.contas ?? [];
  const fazer = async (f: () => Promise<unknown>, ok: string) => {
    setMsg("");
    try { await f(); setMsg(ok); setVersao((v) => v + 1); } catch (e: any) { setMsg(e.message); }
  };
  const alternar = (l: string[], id: string) => l.includes(id) ? l.filter((x) => x !== id) : [...l, id];

  return (
    <div className="grade">
      <Painel titulo="Contas da entrada" cor={COR.frota} classe="c12">
        <p className="pequeno">Cada conta entra com nome e senha e vê só os pacotes marcados. O administrador vê todos e gerencia contas e pacotes.</p>
        {msg && <p className="pequeno">{msg}</p>}
        <Tabela classe="cfg-contas" rotulo="Contas da entrada">
          <thead><tr><th>Conta</th><th>Papel</th><th>Pacotes</th><th>Situação</th><th></th></tr></thead>
          <tbody>
            {contas.map((x) => (
              <tr key={x.nome}>
                <td>{x.nome}</td>
                <td>{x.papel === "admin" ? "administrador" : "operador"}</td>
                <td>{x.papel === "admin" ? <span className="fraco">todos</span> : pacotes.map((pk) => (
                  <label key={pk.id} className="pequeno" style={{ marginRight: 8 }}>
                    <input type="checkbox" checked={x.pacotes.includes(pk.id)}
                      onChange={() => void fazer(() => entrada(`/entrada/contas/${x.nome}`, { pacotes: alternar(x.pacotes, pk.id) }), `pacotes de ${x.nome} atualizados`)} /> {pk.nome}
                  </label>))}</td>
                <td>{x.ativa ? "ativa" : "desativada"}</td>
                <td>
                  <button onClick={() => { const s = window.prompt?.(`Nova senha para ${x.nome} (pelo menos 12 caracteres)`); if (s) void fazer(() => entrada(`/entrada/contas/${x.nome}`, { senha: s }), `senha de ${x.nome} trocada; as sessões dela foram fechadas`); }}>trocar senha</button>{" "}
                  <button onClick={() => void fazer(() => entrada(`/entrada/contas/${x.nome}`, { ativa: !x.ativa }), x.ativa ? `${x.nome} desativada` : `${x.nome} reativada`)}>{x.ativa ? "desativar" : "reativar"}</button>
                </td>
              </tr>))}
          </tbody>
        </Tabela>
      </Painel>
      <Painel titulo="Nova conta" cor={COR.frota} classe="c12">
        <form onSubmit={(e) => { e.preventDefault(); void fazer(() => entrada("/entrada/contas", nova), `conta ${nova.nome} criada`).then(() => setNova({ nome: "", senha: "", papel: "operador", pacotes: [] })); }}>
          <label className="pequeno">Nome <input value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value.toLowerCase() })} required pattern="[a-z][a-z0-9._\-]{1,39}" /></label>{" "}
          <label className="pequeno">Senha <input type="password" value={nova.senha} onChange={(e) => setNova({ ...nova, senha: e.target.value })} required minLength={12} autoComplete="new-password" /></label>{" "}
          <label className="pequeno">Papel <select value={nova.papel} onChange={(e) => setNova({ ...nova, papel: e.target.value })}>
            <option value="operador">operador</option><option value="admin">administrador</option></select></label>
          <div className="pequeno">Pacotes: {pacotes.map((pk) => (
            <label key={pk.id} style={{ marginRight: 8 }}><input type="checkbox" checked={nova.pacotes.includes(pk.id)} onChange={() => setNova({ ...nova, pacotes: alternar(nova.pacotes, pk.id) })} /> {pk.nome}</label>))}</div>
          <button>Criar conta</button>
        </form>
      </Painel>
    </div>
  );
}
