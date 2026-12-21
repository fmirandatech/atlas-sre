/**
 * Terminais conectados à conta (Configuração › Terminais): onde a pessoa rodou atlas conectar. Cada conta vê e
 * desconecta os próprios. Quem faz é a entrada; a tela só pede.
 */
import { useState } from "react";
import { useDados } from "../api.ts";
import { Painel, COR, Tabela, desde } from "../pecas.tsx";
import { t } from "../vocabulario.ts";

async function entrada(rota: string, dados?: unknown) {
  const r = await fetch(rota, dados === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(dados) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro ?? `erro ${r.status}`);
  return j;
}

export function AbaTerminais() {
  const [versao, setVersao] = useState(0), [msg, setMsg] = useState("");
  const l = useDados<any>(() => entrada("/entrada/terminais"), 0, [versao]);
  const terminais: { id: number; nome: string; criado_em: string; usado_em: string }[] = l.dados?.terminais ?? [];
  const desconectar = async (x: { id: number; nome: string }) => {
    if (!window.confirm(t("terminais.confirmar", { nome: x.nome }))) return;
    setMsg("");
    try { await entrada(`/entrada/terminais/${x.id}/revogar`, {}); setMsg(`"${x.nome}" desconectado: a chave dele não vale mais.`); setVersao((v) => v + 1); }
    catch (e: any) { setMsg(e.message); }
  };
  return (
    <div className="grade">
      <Painel titulo={t("terminais.aba")} cor={COR.frota} classe="c12">
        <p className="pequeno">{t("terminais.explica")}</p>
        {msg && <p className="pequeno" role="status">{msg}</p>}
        {l.erro && <p className="pequeno">{String(l.erro)}</p>}
        {!terminais.length ? <p className="pequeno fraco">{t("terminais.vazio")}</p> : (
          <Tabela classe="cfg-terminais" rotulo={t("terminais.aba")}>
            <thead><tr><th>{t("terminais.col.nome")}</th><th>{t("terminais.col.conectado")}</th><th>{t("terminais.col.uso")}</th><th></th></tr></thead>
            <tbody>{terminais.map((x) => (
              <tr key={x.id}><td>{x.nome}</td><td>{desde(x.criado_em)}</td><td>{desde(x.usado_em)}</td>
                <td><button onClick={() => void desconectar(x)}>{t("terminais.desconectar")}</button></td></tr>))}
            </tbody>
          </Tabela>)}
      </Painel>
    </div>
  );
}
