/**
 * Card "Primeiros passos" na Ponte (plano 7): o que falta para usar o Atlas de verdade, com cada passo
 * se marcando sozinho. "Pedir ao Imediato" abre a conversa na sala de controle com o pedido pronto.
 * Some quando tudo está feito, ou com "dispensar" (guardado por pacote neste navegador).
 */
import { useState } from "react";
import { core, useDados, BASE } from "./api.ts";
import { useSecaoVazia, Painel, COR } from "./pecas.tsx";
import { passosFeitos } from "./primeiros-passos.ts";
import { t } from "./vocabulario.ts";

const CHAVE = `atlas.passos.dispensado.${BASE || "direto"}`;
const dispensado = () => { try { return localStorage.getItem(CHAVE) === "1"; } catch { return false; } };

export function PrimeirosPassos() {
  const [fora, setFora] = useState(dispensado());
  const [notif, setNotif] = useState(() => { try { return Notification.permission === "granted"; } catch { return false; } });
  const e = useDados<any>(() => core("/primeiros-passos"), 30000);
  const eu = useDados<any>(() => BASE ? fetch("/entrada/eu").then((r) => (r.ok ? r.json() : null)) : Promise.resolve({ papel: "admin" }), 0);
  const contas = useDados<any>(() => BASE && eu.dados?.papel === "admin" ? fetch("/entrada/contas").then((r) => (r.ok ? r.json() : null)) : Promise.resolve(null), 0, [eu.dados?.papel]);
  const passos = e.dados && eu.dados ? passosFeitos({ ...e.dados, notificacoes: notif, contas: contas.dados?.contas?.length ?? 1, admin: eu.dados.papel === "admin" }) : [];
  const feitos = passos.filter((p) => p.feito).length;
  const some = fora || !e.dados || !eu.dados || feitos === passos.length;
  useSecaoVazia(some);
  if (some) return null;
  const ir = (p: any) => {
    if (p.id === "notificacoes") { try { void Notification.requestPermission().then((r) => setNotif(r === "granted")); } catch { /* sem suporte */ } return; }
    if (p.ir.startsWith("/")) location.assign(p.ir); else location.hash = p.ir.slice(1);
  };
  const imediato = (pedido: string) => location.assign(`/atlas/#missoes?agente=imediato&pedido=${encodeURIComponent(pedido)}`);
  return (
    <Painel titulo={`Primeiros passos · ${feitos} de ${passos.length}`} cor={COR.missao} classe="c12">
      <ol className="primeiros-passos">
        {passos.map((p) => (
          <li key={p.id} className={p.feito ? "feito" : ""}>
            <span className="marca" aria-hidden>{p.feito ? "✓" : "○"}</span>
            <div><b>{p.titulo}</b><div className="pequeno fraco">{p.dica}</div></div>
            <span className="acoes-passo">{!p.feito && p.imediato && BASE && <button className="pilula contorno" style={{ ["--cor" as any]: "var(--missao)" }} onClick={() => imediato(p.imediato!)} title={t("primeiros-passos.pedir.dica")}>{t("primeiros-passos.pedir.botao")}</button>}{!p.feito && <button className="pilula" style={{ ["--cor" as any]: "var(--missao)" }} onClick={() => ir(p)}>{p.id === "notificacoes" ? "ativar" : "ir"}</button>}</span>
          </li>
        ))}
      </ol>
      <button className="pilula contorno" onClick={() => { try { localStorage.setItem(CHAVE, "1"); } catch { /* ok */ } setFora(true); }}>dispensar</button>
    </Painel>
  );
}
