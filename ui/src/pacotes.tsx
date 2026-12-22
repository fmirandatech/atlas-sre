/**
 * Seletor de pacote e sino de notificações. Cada pacote tem a sua Ponte (a sua porta); trocar de
 * pacote é abrir a Ponte dele. Entre pacotes só passam contagens (GET /contagens de cada core).
 * Atrás da entrada única, a lista vem da entrada (só os pacotes da conta) e tudo vai pelo caminho /<id>/.
 */
import { useEffect, useRef, useState } from "react";
import { usePopover } from "./flutuante.ts";
import { web, BASE } from "./api.ts";
import { useVersao, ROTA_DA_VERSAO } from "./versao.tsx";
import { t } from "./vocabulario.ts";
import { juntarContagens, linhaDoPacote, type Contagens, type ItemSino } from "./notificacoes.ts";

export interface PacoteDaPonte { id: string; nome: string; porta_web: number; porta_core: number; atual: boolean }

const urlDe = (porta: number) => `${location.protocol}//${location.hostname}:${porta}/`;
/** Endereço da Ponte do pacote: pelo caminho (entrada) ou pela porta (acesso direto). */
const ponteDe = (p: PacoteDaPonte) => BASE ? `/${p.id}/` : urlDe(p.porta_web);
const contagensUrl = (p: PacoteDaPonte) => BASE ? `/${p.id}/core/contagens` : `${urlDe(p.porta_core)}contagens`;

/** Atrás da entrada: os pacotes da conta. */
async function pacotesDaEntrada(): Promise<PacoteDaPonte[]> {
  const r = await fetch("/entrada/pacotes");
  if (!r.ok) return [];
  const d = await r.json();
  return (d?.pacotes ?? []).map((p: any) => ({ id: p.id, nome: p.nome, porta_web: 0, porta_core: 0, atual: `/${p.id}` === BASE }));
}

/** Sai da entrada (fecha a sessão) e volta para o login. */
export async function sair(): Promise<void> {
  await fetch("/entrada/sair", { method: "POST" }).catch(() => null);
  location.assign("/entrada/login");
}

async function contagensDe(p: PacoteDaPonte): Promise<Contagens | null> {
  try {
    const r = await fetch(contagensUrl(p), { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const d = await r.json();
    return { aguardando: Number(d.aguardando) || 0, rodando: Number(d.rodando) || 0, concluidas_24h: Number(d.concluidas_24h) || 0 };
  } catch { return null; }
}

/** Lista de pacotes do registro e as contagens de cada um, a cada 15 s. Sem registro: lista vazia. */
export function usePacotes(): { pacotes: PacoteDaPonte[]; itens: ItemSino[]; total: number } {
  const [pacotes, setPacotes] = useState<PacoteDaPonte[]>([]);
  const [sino, setSino] = useState<{ itens: ItemSino[]; total: number }>({ itens: [], total: 0 });
  useEffect(() => {
    let vivo = true;
    const rodar = async () => {
      const lista: PacoteDaPonte[] = BASE ? await pacotesDaEntrada().catch(() => []) : await web("/api/pacotes").then((d: any) => d?.pacotes ?? []).catch(() => []);
      if (!vivo) return;
      setPacotes(lista);
      const r = await Promise.all(lista.map(async (p) => ({ pacote: { id: p.id, nome: p.nome }, contagens: await contagensDe(p) })));
      if (vivo) setSino(juntarContagens(r));
    };
    void rodar();
    const t = setInterval(rodar, 15000);
    return () => { vivo = false; clearInterval(t); };
  }, []);
  return { pacotes, ...sino };
}

/** "pacote X ▾": abre a lista dos pacotes; o número ao lado é quantas aprovações esperam lá. */
export function SeletorPacote({ pacotes, itens }: { pacotes: PacoteDaPonte[]; itens: ItemSino[] }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const lista = usePopover<HTMLDivElement>(ref, aberto, () => setAberto(false));
  const atual = pacotes.find((p) => p.atual);
  if (!atual) return null;
  const aguardando = (id: string) => itens.find((i) => i.id === id)?.aguardando ?? 0;
  return (
    <span className="seletor-pacote" ref={ref}>
      <button className="seletor-botao" onClick={() => setAberto(!aberto)} aria-expanded={aberto} aria-haspopup="menu" title="trocar de pacote">
        pacote {atual.nome} ▾
      </button>
      {aberto && (
        <div ref={lista} className="seletor-lista" role="menu">
          {pacotes.map((p) => (
            <button key={p.id} role="menuitem" className={`seletor-item ${p.atual ? "atual" : ""}`}
              onClick={() => { if (!p.atual) location.assign(ponteDe(p)); else setAberto(false); }}>
              {p.nome}{aguardando(p.id) > 0 && <span className="contagem-discreta" title="aprovações aguardando você">{aguardando(p.id)}</span>}
            </button>
          ))}
          {BASE && <button role="menuitem" className="seletor-item" onClick={() => void sair()} title="fecha a sua sessão neste navegador">Sair</button>}
        </div>
      )}
    </span>
  );
}

/** Sino: total de aprovações aguardando em todos os pacotes; a lista diz onde, sem conteúdo. */
export function Sino({ pacotes, itens, total }: { pacotes: PacoteDaPonte[]; itens: ItemSino[]; total: number }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const lista = usePopover<HTMLDivElement>(ref, aberto, () => setAberto(false));
  const v = useVersao(), nova = v?.avisar ? v.nova : null;
  if (!pacotes.length) return null;
  const ir = (id: string) => {
    const p = pacotes.find((x) => x.id === id);
    if (!p) return;
    if (p.atual) { location.hash = "#missoes"; setAberto(false); } else location.assign(`${ponteDe(p)}#missoes`);
  };
  return (
    <div className="sino" ref={ref}>
      <button className={`sino-botao ${total ? "atencao" : ""}`} onClick={() => setAberto(!aberto)} aria-expanded={aberto} aria-haspopup="menu"
        aria-label={total ? `notificações: ${total} aprovação(ões) aguardando você` : "notificações por pacote"}
        title={total ? `${total} aprovação(ões) aguardando você` : "notificações por pacote"}>
        <span aria-hidden="true">🔔</span>{total > 0 ? <span className="sino-n">{total}</span> : nova && <span className="sino-ponto" title={t("versao.sino", { versao: nova.versao })} />}
      </button>
      {aberto && (
        <div ref={lista} className="sino-lista" role="menu">
          {nova && <button role="menuitem" className="sino-item" onClick={() => { location.hash = ROTA_DA_VERSAO; setAberto(false); }}>{t("versao.sino", { versao: nova.versao })}</button>}
          {itens.map((i) => (
            <button key={i.id} role="menuitem" className={`sino-item ${i.fora ? "fora" : ""} ${i.aguardando ? "atencao" : ""}`} onClick={() => ir(i.id)}>
              {linhaDoPacote(i)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
