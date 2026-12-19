/**
 * A tripulação no topo da Ponte: um avatar por agente do pacote, com o estado (livre, trabalhando,
 * esperando você). Clique: agente livre abre o despacho já com ele; ocupado abre a missão dele.
 */
import { core, useDados, CORE } from "./api.ts";
import { brasao, rotuloEstado } from "./tripulacao.ts";
import { t as vt } from "./vocabulario.ts";

/** O avatar de um agente, igual em toda a Ponte: a imagem dele, se tiver; senão o brasão pelo nome e pela cor. */
export function avatarDe(m: { nome?: string | null; cor?: string | null; avatar?: string | null } | null | undefined, id?: string | null): string {
  return m?.avatar ? `${CORE}${m.avatar}` : brasao(m?.nome || id || "?", m?.cor ?? null);
}

/** Avatar pelo id do agente, a partir da tripulação do pacote (o mesmo do topo). */
export function useAvatares(): (id: string | null | undefined) => string {
  const t = useDados<any>(() => core("/tripulacao"), 60000);
  const lista: Membro[] = t.dados?.tripulacao ?? [];
  return (id) => avatarDe(lista.find((m) => m.id === id), id);
}

interface Membro { id: string; nome: string; tipo: string; cargo: string | null; cor: string | null; avatar: string | null; estado: string; missao?: number; descricao: string }

export function Tripulacao() {
  const t = useDados<any>(() => core("/tripulacao"), 10000);
  const lista: Membro[] = t.dados?.tripulacao ?? [];
  if (!lista.length) return null;
  const ir = (m: Membro) => {
    const alvo = m.missao ? `#missao-${m.missao}` : `#missoes?agente=${m.id}`;
    if (location.hash !== alvo) { location.hash = alvo; return; }
    // Já está na missão: leva até o pedido de permissão (ou ao topo) e destaca.
    const el = document.querySelector<HTMLElement>(".aprovacao") ?? document.querySelector<HTMLElement>("main, .grade");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.classList.add("destaque"); setTimeout(() => el?.classList.remove("destaque"), 1600);
  };
  return (
    <div className="tripulacao" role="list" aria-label={vt("tripulacao.barra.aria")}>
      {lista.slice(0, 8).map((m) => (
        <button key={m.id} role="listitem" className={`tripulante ${m.estado}`} onClick={() => ir(m)}
          title={`${m.nome}${m.cargo ? ` · ${m.cargo}` : ""} · ${rotuloEstado(m)}${m.missao ? "" : ` · ${vt("tripulacao.barra.clique")}`}`}>
          <img src={avatarDe(m)} alt="" />
          <span className="ponto" aria-hidden="true" />
          <span className="nome">{m.nome}</span>
        </button>
      ))}
      <a className="tripulante novo" href="#tripulacao" title={vt("tripulacao.barra.novo")}>+</a>
    </div>
  );
}
