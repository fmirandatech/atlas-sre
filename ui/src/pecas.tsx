/** Peças da Ponte: painel com faixa de função, lâmpada, tabela, segmentos, markdown, copiar. */
import { inlineMd } from "./md-inline.ts";
import { ambientePeloNome, nomeComparavel } from "../../src/core/regras-de-nome.ts";
import { regrasDeNome } from "./nomes.ts";
import { createContext, useContext, useEffect, useState, type ReactNode, type CSSProperties } from "react";

export const COR = {
  frota: "var(--frota)", missao: "var(--missao)", saude: "var(--saude)", alerta: "var(--alerta)", comms: "var(--comms)",
} as const;

/** A largura que a Ponte calculou para a seção (c4, c6, c12): vence a do painel. Sem ela, vale a do painel. */
export const LarguraDaSecao = createContext<string | null>(null);

/** Como um painel avisa a Ponte que está vazio (e some), para a largura dos vizinhos não contar com ele. */
export const AvisarVazio = createContext<((vazio: boolean) => void) | null>(null);
export function useSecaoVazia(vazio: boolean) {
  const avisar = useContext(AvisarVazio);
  useEffect(() => { avisar?.(vazio); }, [vazio]);
}
/** Para seção que some sem ser um componente próprio (ex.: "Aguardando você" sem pedidos). */
export function SeVazia({ vazio }: { vazio: boolean }) { useSecaoVazia(vazio); return null; }

export function Painel({ titulo, cor, acoes, children, classe = "", style }: {
  titulo: string; cor?: string; acoes?: ReactNode; children: ReactNode; classe?: string; style?: CSSProperties;
}) {
  const l = useContext(LarguraDaSecao);
  const cls = l ? (/\bc(4|6|12)\b/.test(classe) ? classe.replace(/\bc(4|6|12)\b/, l) : `${classe} ${l}`) : classe;
  return (
    <section className={`painel ${cls}`} style={{ ["--cor" as any]: cor, ...style }}>
      <header><h2>{titulo}</h2>{acoes && <div className="acoes">{acoes}</div>}</header>
      <div className="corpo">{children}</div>
    </section>
  );
}

/**
 * Lâmpada de estado. No mouse o estado vem no title; o aria-label o lê para quem usa leitor de tela.
 * Com `rotulo`, o texto aparece escrito ao lado em tela de toque (onde não há title):
 * `rotulo` sozinho repete o título (ou o estado); `rotulo="texto"` usa outro texto.
 */
export function Lampada({ estado, titulo, rotulo }: { estado: string; titulo?: string; rotulo?: boolean | string }) {
  const texto = titulo ?? estado;
  const luz = <span className={`lampada ${estado.replace(/\s+/g, "-")}`} role="img" title={texto} aria-label={texto} />;
  if (!rotulo) return luz;
  return <>{luz}<span className="lampada-rotulo" aria-hidden="true">{typeof rotulo === "string" ? rotulo : texto}</span></>;
}

/**
 * Tabela que cabe em qualquer tela: rola de lado quando não cabe, com a primeira coluna parada.
 * Recebe o <thead>/<tbody> como filhos; `classe` vai na <table> (além de "tabela"), `rotulo`
 * nomeia a área de rolagem para o leitor de tela (e ela recebe foco, para rolar pelo teclado).
 */
export function Tabela({ children, classe = "", rotulo, style }: { children: ReactNode; classe?: string; rotulo?: string; style?: CSSProperties }) {
  return (
    <div className="tabela-rolavel" role={rotulo ? "region" : undefined} aria-label={rotulo} tabIndex={rotulo ? 0 : undefined} style={style}>
      <table className={`tabela ${classe}`.trim()}>{children}</table>
    </div>
  );
}

export function Segmentos({ valor, total = 10, cor }: { valor: number; total?: number; cor?: string }) {
  const on = Math.round(Math.max(0, Math.min(1, valor)) * total);
  return <div className="segmentos" style={{ ["--cor" as any]: cor }}>{Array.from({ length: total }, (_, i) => <i key={i} className={i < on ? "on" : ""} />)}</div>;
}

export function Copiar({ texto, rotulo = "copiar" }: { texto: string; rotulo?: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="pilula contorno" onClick={async () => {
      try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 1500); } catch { /* sem área de transferência */ }
    }}>{ok ? "copiado" : rotulo}</button>
  );
}

export function desde(iso: string | null | undefined): string {
  if (!iso) return "-";
  const min = (Date.now() - new Date(iso).getTime()) / 60000;
  if (min < 0) { const m = -min; return m < 60 ? `em ${Math.round(m)} min` : m < 2880 ? `em ${Math.round(m / 60)} h` : `em ${Math.round(m / 1440)} d`; }
  return min < 1 ? "agora" : min < 60 ? `há ${Math.round(min)} min` : min < 2880 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} d`;
}

export const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * Markdown mínimo: o que os agentes e as notas do Obsidian produzem (títulos, listas, negrito, itálico,
 * código, blocos, citações, tabelas simples). `aoWiki` liga os [[links]] do Obsidian.
 */
export function Md({ texto, aoWiki }: { texto: string; aoWiki?: (nome: string) => void }) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const inline = (s: string) => inlineMd(s, !!aoWiki);
  const out: string[] = []; let lista = false; let codigo: string[] | null = null; let cit: string[] | null = null; let tab: string[][] | null = null;
  const fecharCit = () => { if (cit) { out.push(`<blockquote>${cit.map((l) => inline(l)).join("<br/>")}</blockquote>`); cit = null; } };
  const fecharTab = () => {
    if (!tab) return;
    const [cab, ...linhas] = tab;
    out.push(`<div class="tabela-rolavel"><table class="tabela md-tabela"><thead><tr>${cab.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${linhas.map((l) => `<tr>${l.map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
    tab = null;
  };
  const fecharLista = () => { if (lista) { out.push("</ul>"); lista = false; } };
  for (const l of String(texto ?? "").split("\n")) {
    if (/^\s*```/.test(l)) { if (codigo) { out.push(`<pre class="cmd">${esc(codigo.join("\n"))}</pre>`); codigo = null; } else { fecharLista(); fecharCit(); fecharTab(); codigo = []; } continue; }
    if (codigo) { codigo.push(l); continue; }
    const q = l.match(/^\s*>\s?(.*)$/);
    if (q) { fecharLista(); fecharTab(); (cit ??= []).push(q[1]); continue; }
    fecharCit();
    if (/^\s*\|.*\|\s*$/.test(l)) {
      fecharLista();
      const celulas = l.trim().slice(1, -1).split("|").map((c) => c.trim());
      if (celulas.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      (tab ??= []).push(celulas); continue;
    }
    fecharTab();
    const li = l.match(/^\s*[-*]\s+(.*)$/);
    if (li) { if (!lista) { out.push("<ul>"); lista = true; } out.push(`<li>${inline(li[1])}</li>`); continue; }
    fecharLista();
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h3>${inline(h[2])}</h3>`); continue; }
    if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  if (codigo) out.push(`<pre class="cmd">${esc(codigo.join("\n"))}</pre>`);
  fecharCit(); fecharTab(); fecharLista();
  return <div className="md" onClick={aoWiki ? (e) => {
    const a = (e.target as HTMLElement).closest("a.wiki") as HTMLElement | null;
    if (a) { e.preventDefault(); aoWiki(a.dataset.wiki ?? ""); }
  } : undefined} dangerouslySetInnerHTML={{ __html: out.join("") }} />;
}

/** Data de bordo do Atlas: ano.dia-do-ano (a mesma do relógio da Ponte). */
export function dataDeBordo(d: Date | string = new Date()): string {
  const x = new Date(d);
  const ini = new Date(x.getFullYear(), 0, 0);
  const dia = Math.floor((x.getTime() - ini.getTime() - (x.getTimezoneOffset() - ini.getTimezoneOffset()) * 60000) / 86400000);
  return `${x.getFullYear()}.${String(dia).padStart(3, "0")}`;
}

export const ROTULO_ESTADO_MISSAO: Record<string, string> = {
  fila: "na fila", rodando: "rodando", aguardando: "aguardando você", concluida: "concluída", falhou: "falhou", cancelada: "cancelada",
};
export const ROTULO_SEV: Record<string, string> = { crit: "crítico", warn: "atenção", "no-data": "sem dado", ok: "ok" };
export const ROTULO_DESF: Record<string, string> = {
  A: "resolver: causa nossa, dá para fechar", B: "encaminhar a outro time", C: "passageiro: propor fechar sem ação",
  D: "fica aberto com o DevOps", monitorar: "só acompanhar",
};

// ---- ambiente (etiqueta de produção / não produção) ---------------------------------------

export type Ambiente = "prod" | "staging" | "dev" | "fea";
export const ROTULO_AMB: Record<Ambiente, string> = { prod: "produção", staging: "homologação", dev: "desenvolvimento", fea: "feature" };

/** Ambiente de um caso do Atlas: o do inventário; coletor pelo nome do datasource; sem nada, a classe decide. */
export function ambienteDoCaso(c: { ambiente?: string | null; chave?: string; classe?: string }): Ambiente | null {
  if (c.ambiente && c.ambiente in ROTULO_AMB) return c.ambiente as Ambiente;
  // Pelo nome: o fim de cada parte da chave (antes ou depois do ":"), pelas regras do pacote.
  for (const parte of String(c.chave ?? "").split(":")) { const a = ambientePeloNome(parte, regrasDeNome()); if (a) return a; }
  return c.classe === "nao-prod" ? null : "prod";
}

/** PRODUÇÃO em vermelho-alaranjado; homologação, desenvolvimento e feature em ciano. */
export function EtiquetaAmbiente({ amb, protegido }: { amb: Ambiente | null; protegido?: boolean }) {
  const prod = amb === "prod";
  return (
    <span className={`etiqueta amb ${prod ? "amb-prod" : "amb-nao-prod"}`} title={protegido ? "produção protegida: nenhum agente age aqui" : undefined}>
      {amb ? ROTULO_AMB[amb] : "não produtivo"}{protegido ? " · protegido" : ""}
    </span>
  );
}

/** Nome de cluster comparável entre o inventário e o Grafana, pelas regras de nome do pacote. */
export const clusterComparavel = (c: string | null | undefined) => nomeComparavel(c, regrasDeNome());
