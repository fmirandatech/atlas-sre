/**
 * Mapa do briefing e das frentes (blocos `briefing:` e `frentes:` do .atlas/pacote.yaml): as buscas do
 * sistema de chamados, o GitLab da esteira, a sonda da rede interna, os arquivos de contexto e de pedido da
 * IA (dentro da pasta do pacote), os modelos e os tetos. O núcleo faz a coleta, o retrato, a comparação
 * e chama a IA; o pacote só declara.
 */
import { arquivoDoPacote } from "../chamados/mapeamento.ts";
import { lerYamlDoPacote } from "../demanda/mapa.ts";

export interface MapaBriefing {
  jira: { atribuidos: string; seguindo: string; maximo: number; comentarios: number };
  gitlab: { provedor: string; max_detalhe: number };
  rede: { sonda: string | null; timeout: number; obrigatoria: boolean };
  contexto: string; pedidos: { diario: string; semanal: string };
  modelos: { diario: string; semanal: string }; turnos: number; teto_usd: { diario: number; semanal: number };
}
export interface MapaFrentes { jql: string; cobranca_dias: number; contexto: string; modelo: string; teto_usd: number; usuarios_gitlab: string[]; prefixos: string[] | null }

const num = (v: unknown, padrao: number) => (Number.isFinite(Number(v)) && v !== undefined && v !== null ? Number(v) : padrao);
const txt = (v: unknown, campo: string): string => { if (typeof v !== "string" || !v.trim()) throw new Error(`.atlas/pacote.yaml: falta ${campo}`); return v; };

export function lerMapaBriefing(pasta: string): MapaBriefing | null {
  const b = lerYamlDoPacote(pasta).briefing;
  if (!b) return null;
  const sonda = b.rede?.sonda ? String(b.rede.sonda) : null;
  if (sonda && !/^[A-Za-z0-9.-]+:\d{1,5}$/.test(sonda)) throw new Error(".atlas/pacote.yaml: briefing.rede.sonda precisa ser host:porta");
  return {
    jira: { atribuidos: txt(b.jira?.atribuidos, "briefing.jira.atribuidos"), seguindo: txt(b.jira?.seguindo, "briefing.jira.seguindo"),
      maximo: num(b.jira?.maximo, 120), comentarios: num(b.jira?.comentarios, 10) },
    gitlab: { provedor: txt(b.gitlab?.provedor, "briefing.gitlab.provedor"), max_detalhe: num(b.gitlab?.max_detalhe, 40) },
    rede: { sonda, timeout: num(b.rede?.timeout, 4), obrigatoria: b.rede?.obrigatoria === true },
    contexto: arquivoDoPacote(pasta, b.contexto, /\.md$/, "briefing.contexto"),
    pedidos: { diario: arquivoDoPacote(pasta, b.pedidos?.diario, /\.md$/, "briefing.pedidos.diario"), semanal: arquivoDoPacote(pasta, b.pedidos?.semanal, /\.md$/, "briefing.pedidos.semanal") },
    modelos: { diario: txt(b.modelos?.diario, "briefing.modelos.diario"), semanal: txt(b.modelos?.semanal, "briefing.modelos.semanal") },
    turnos: num(b.turnos, 25), teto_usd: { diario: num(b.teto_usd?.diario, 1.5), semanal: num(b.teto_usd?.semanal, 4) },
  };
}

export function lerMapaFrentes(pasta: string): MapaFrentes | null {
  const f = lerYamlDoPacote(pasta).frentes;
  if (!f) return null;
  return {
    jql: txt(f.jql, "frentes.jql"), cobranca_dias: num(f.cobranca_dias, 3),
    contexto: arquivoDoPacote(pasta, f.contexto, /\.md$/, "frentes.contexto"),
    modelo: txt(f.modelo, "frentes.modelo"), teto_usd: num(f.teto_usd, 3),
    usuarios_gitlab: (Array.isArray(f.usuarios_gitlab) ? f.usuarios_gitlab : []).map(String),
    // Prefixos de chave para ligar MR e sessão a um chamado; sem eles, os de chamados.prefixos.
    prefixos: Array.isArray(f.prefixos) ? f.prefixos.map(String).filter((x: string) => /^[A-Z][A-Z0-9]{1,15}$/.test(x)) : null,
  };
}
