/**
 * Pacotes de ambiente. O núcleo do Atlas (missões, portão, motores, ponte) não sabe
 * nada de um ambiente específico; tudo o que é de um lugar entra por um pacote em
 * packs/<id>/pacote.ts, que exporta por padrão um `PacoteAtlas`.
 *
 * Pontos de encaixe (todos opcionais):
 *  - migracoes: SQL do pacote, aplicado depois do schema do núcleo;
 *  - papeis / times / doutrina: agentes despacháveis e as regras do ambiente no prompt;
 *  - mcpJson: servidores MCP que os papéis podem citar nas ferramentas;
 *  - ferramentas: ferramentas de LEITURA do atlas-mcp (Prometheus, Jira, notas...);
 *  - classificarComando: o classificador do portão para comandos em host;
 *  - acoes: pastas do catálogo de ações (executor e acao_catalogo);
 *  - estacoes: serviços contínuos (systemd --user) que aparecem na Frota, com script e agenda
 *    para o instalador gerar as units;
 *  - rotasWeb / paginas / recursos: o que o pacote acrescenta à ponte.
 *
 * Invariante: pacote não executa ação fora do portão. Ferramenta de AÇÃO só existe
 * no núcleo (ssh_comando, acao_catalogo), que passa pelo portão antes de rodar.
 * Sem pacote nenhum o Atlas sobe em modo demonstração.
 */
import { existsSync, readFileSync } from "node:fs";
import { parse as parseYaml } from "yaml";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "../config.ts";
import { atlasConfig, type PacoteRegistrado } from "./configuracao.ts";
import type { ProvedorDef } from "./esteira/tipos.ts";
import type { RegraTriagem } from "./esteira/triagem.ts";
import { lerMapaChamados } from "./chamados/mapeamento.ts";
import { lerMapaAlertas as lerMapaAlertasSync } from "./alertas/mapa.ts";
import { lerMapaDiario } from "./diario/mapa.ts";
import { lerMapaBriefing as lerMapaBriefingSync, lerMapaFrentes as lerMapaFrentesSync } from "./briefing/mapa.ts";
import { pastaDaMissao } from "./motores/ambiente.ts";
import { lerPacoteYaml } from "./pacote-yaml.ts";

export interface Classificacao { decision: "allow" | "deny"; reason: string; category: string; host?: string }

export interface TimeDef { id: string; nome: string; descricao: string; papeis: string[]; lider: string }

export interface EstacaoDef {
  id: string; nome: string; funcao: string; servico: string; timer: string | null;
  /** Script a rodar (relativo à raiz do Atlas) e agenda (OnCalendar do systemd). Usados pelo instalador. */
  script?: string; agenda?: string;
}

/** Rota web do pacote, servida pelo atlas-web. Só leitura ou gatilho em state/; nunca executa processo. */
export type RotaWeb = (url: URL) => Promise<{ status: number; corpo: unknown }>;

/** Rota do atlas-core declarada pelo pacote (ex.: a estação Configuração). Recebe o corpo JSON e os parâmetros (:id). */
export type RotaCore = (url: URL, corpo: any, params: Record<string, string>) => Promise<{ status: number; corpo: unknown }>;

export interface PacoteAtlas {
  id: string;
  nome: string;
  descricao: string;
  migracoes?: string[];
  papeis?: string[];
  times?: TimeDef[];
  doutrina?: string;
  mcpJson?: string;
  ferramentas?: () => Promise<any[]>;
  classificarComando?: (comando: string) => Classificacao;
  acoes?: string[];
  estacoes?: EstacaoDef[];
  /** Rotas do atlas-web, chave "GET /api/x" ou "POST /api/y". Rota do núcleo com o mesmo nome vence. */
  rotasWeb?: () => Promise<Record<string, RotaWeb>>;
  /** Páginas estáticas extras: prefixo → pasta (ex.: "/v1" → painel antigo). */
  paginas?: Record<string, string>;
  /** O que a ponte pode mostrar: "casos", "frentes", "briefing". Estação sem recurso fica oculta. */
  recursos?: string[];
  /** Rotas do atlas-core ("GET /config/x", "POST /config/y/:id"). Só o core grava; a Ponte só pede. */
  rotasCore?: () => Promise<Record<string, RotaCore>>;
  /** Datasource de telemetria esperado para um cluster (explica "sem telemetria" na saúde). */
  datasourceDoCluster?: (cluster: string) => string | null;
  /** Contextos de missão do ambiente (ex.: "chamado" → o chamado lido na hora do Jira). */
  contextos?: Record<string, (ref: string) => Promise<{ titulo: string; texto: string }>>;
  /**
   * Ações de escrita fora dos hosts (ex.: criar projeto no GitLab, abrir MR, criar path no Vault).
   * O atlas-mcp transforma cada uma numa ferramenta que confere a autonomia da missão, mostra o
   * plano no portão e só executa depois da aprovação do operador. Ver src/mcp/atlas-mcp.ts.
   */
  acoesExternas?: () => Promise<AcaoExterna[]>;
  /** Missão terminou (concluída ou falhou): o pacote registra onde quiser (ex.: Obsidian). Erro não afeta a missão. */
  aoTerminarMissao?: (m: Record<string, any>) => Promise<void>;
  /** Esteira (CI/CD): as instâncias de GitLab/GitHub do ambiente e como ler o token de cada uma. */
  esteira?: { provedores: () => ProvedorDef[]; regras?: RegraTriagem[] };
  /** Rastreador de chamados do ambiente: como montar o link de uma chave e quais prefixos de chave existem (ex.: "OPS"). */
  chamados?: { url: (chave: string) => string; prefixos: string[] };
  /**
   * Provisório (pacote legado): o que os chamados do núcleo ainda pedem a funcionalidades não convertidas
   * (próximo passo das frentes, nota do chamado, registro do comentário). Sai com a conversão delas.
   */
  chamadosExtras?: {
    frentes?: (chaves: string[]) => Promise<Map<string, { frente?: { proximo_passo: string | null; prioridade: string | null } | null }>>;
  };

}

/** O que uma ação de escrita vai fazer, para o card do portão. `jaFeito` pula a aprovação (nada a fazer). */
export interface PlanoAcao {
  resumo: string;               // em português, o que muda no mundo
  alvo: string;                 // ex.: "GitLab · creditoconsignado/csg-creditotrabalhador/x"
  chamadas: string[];           // chamadas exatas (método, URL, payload resumido), sem segredo
  categoria: string;            // ex.: "gitlab-escrita"
  jaFeito?: string | null;      // se já existe: explica e não pede nada
  dados: unknown;               // o que executar() precisa
}
export interface ResultadoAcao { ok: boolean; mensagem: string; url?: string | null; itens?: string[] }
export interface ContextoAcao { missaoId: number | null; contextoTipo: string | null; contextoRef: string | null }
export interface AcaoExterna {
  nome: string;
  descricao: string;
  schema: Record<string, any>;  // shape do zod
  /** Rótulo da entrega ("projeto criado", "MR aberto", "path do Vault"), para o resumo da missão. */
  entrega: string;
  planejar(entrada: any, ctx: ContextoAcao): Promise<PlanoAcao>;
  executar(plano: PlanoAcao, ctx: ContextoAcao): Promise<ResultadoAcao>;
}

/** Onde está o pacote: <pasta>/.atlas/legado para pacote de pasta de trabalho, senão packs/<id> no repositório. */
export function caminhoDoPacote(r: PacoteRegistrado): string {
  return r.pasta ? join(r.pasta, ".atlas", "legado") : join(ROOT, "packs", r.id);
}

export async function carregarPacotes(regs: PacoteRegistrado[] = atlasConfig.pacotes): Promise<PacoteAtlas[]> {
  const out: PacoteAtlas[] = [];
  for (const r of regs) {
    const arq = join(caminhoDoPacote(r), "pacote.ts");
    // Pacote só declarativo: a pasta tem .atlas/pacote.yaml e nenhum código legado.
    const yaml = r.pasta ? join(r.pasta, ".atlas", "pacote.yaml") : null;
    if (!existsSync(arq) && yaml && existsSync(yaml)) {
      const d = parseYaml(readFileSync(yaml, "utf8")) ?? {};
      out.push({ id: r.id, nome: String(d.nome ?? r.id), descricao: String(d.descricao ?? "") });
      continue;
    }
    if (!existsSync(arq)) throw new Error(`pacote "${r.id}" listado em atlas.config.yaml não existe (esperado ${arq})`);
    const m = await import(pathToFileURL(arq).href);
    const p: PacoteAtlas = m.default;
    if (!p?.id || p.id !== r.id) throw new Error(`pacote ${arq} não exporta um PacoteAtlas com id "${r.id}"`);
    out.push(p);
  }
  return out;
}

export const pacotes: PacoteAtlas[] = await carregarPacotes();
export const demonstracao = pacotes.length === 0;

/** O que os pacotes carregados oferecem, já somado. */
export const doPacote = {
  papeis: pacotes.flatMap((p) => p.papeis ?? []),
  times: pacotes.flatMap((p) => p.times ?? []),
  doutrina: pacotes.map((p) => p.doutrina?.trim()).filter(Boolean).join("\n\n"),
  mcpJson: pacotes.map((p) => p.mcpJson).filter((x): x is string => !!x),
  acoes: pacotes.flatMap((p) => p.acoes ?? []),
  /** Se algum pacote traz ações de fora (o Executor só aparece com ações). */
  temAcoesExternas: pacotes.some((p) => typeof p.acoesExternas === "function"),
  estacoes: [...estacoesDoNucleo(), ...pacotes.flatMap((p) => p.estacoes ?? [])].filter((e, i, xs) => xs.findIndex((x) => x.id === e.id) === i),
  classificar: pacotes.find((p) => p.classificarComando)?.classificarComando ?? null,
  recursos: [...new Set(pacotes.flatMap((p) => p.recursos ?? []))],
  paginas: Object.assign({}, ...pacotes.map((p) => p.paginas ?? {})) as Record<string, string>,
  datasourceDoCluster: (c: string) => { for (const p of pacotes) { const d = p.datasourceDoCluster?.(c); if (d) return d; } return null; },
  async acoesExternas(): Promise<AcaoExterna[]> {
    // Do núcleo: MR proposto num repositório com papel (só quando há provedor de CI declarado).
    const out: AcaoExterna[] = this.provedoresCI().length ? (await import("./esteira/acoes.ts")).acoesEsteira() : [];
    out.push(...await acoesDeDemanda(this.provedoresCI()));
    for (const p of pacotes) for (const a of (await p.acoesExternas?.()) ?? []) if (!out.some((x) => x.nome === a.nome)) out.push(a);
    return out;
  },
  async aoTerminarMissao(m: Record<string, any>): Promise<void> {
    // Núcleo: a nota da missão e o histórico dos chamados no diário em Markdown do pacote.
    try {
      const { diarioDoPacote, registrarMissao } = await import("./diario/gravar.ts");
      const dia = await diarioDoPacote();
      if (dia) { const { q } = await import("../db/client.ts"); await registrarMissao(dia.mapa, q as any, dia.url, m as any); }
    } catch (e: any) { console.error(`diário: nota da missão ${m.id} falhou: ${e?.message ?? e}`); }
    for (const p of pacotes) {
      if (!p.aoTerminarMissao) continue;
      try { await p.aoTerminarMissao(m); }
      catch (e: any) { console.error(`pacote ${p.id}: registro da missão ${m.id} falhou: ${e?.message ?? e}`); }
    }
  },
  /** Instâncias de GitLab/GitHub declaradas pelos pacotes (id repetido: vale o primeiro). */
  provedoresCI(): ProvedorDef[] {
    const out: ProvedorDef[] = [];
    for (const p of pacotes) for (const d of p.esteira?.provedores() ?? []) if (!out.some((x) => x.id === d.id)) out.push(d);
    return out;
  },
  /** Regras de triagem do ambiente (vêm antes das genéricas). */
  regrasTriagem(): RegraTriagem[] { return pacotes.flatMap((p) => p.esteira?.regras ?? []); },
  async rotasWeb(): Promise<Record<string, RotaWeb>> {
    const out: Record<string, RotaWeb> = {};
    for (const p of pacotes) for (const [k, f] of Object.entries((await p.rotasWeb?.()) ?? {})) out[k] ??= f;
    return out;
  },
  async rotasCore(): Promise<Record<string, RotaCore>> {
    const out: Record<string, RotaCore> = {};
    for (const p of pacotes) for (const [k, f] of Object.entries((await p.rotasCore?.()) ?? {})) out[k] ??= f;
    return out;
  },
  /** Contexto de missão de um tipo declarado por pacote; null se nenhum pacote conhece o tipo. */
  chamadosExtras: pacotes.find((p) => p.chamadosExtras)?.chamadosExtras ?? null,
  async contexto(tipo: string, ref: string): Promise<{ titulo: string; texto: string } | null> {
    if (tipo === "grafana") {
      const { contextoGrafana, depsDeAlertas } = await import("./alertas/chamado.ts");
      const d = await depsDeAlertas();
      if (d) return contextoGrafana(d, ref);
    }
    if (tipo === "chamado") {
      const { contextoDoNucleo } = await import("./chamados/rotas.ts");
      const { depsDoPacote } = await import("./chamados/deps.ts");
      const c = await contextoDoNucleo(depsDoPacote, ref);
      if (c) return c;
    }
    for (const p of pacotes) { const f = p.contextos?.[tipo]; if (f) return f(ref); }
    return null;
  },
  async ferramentas(): Promise<any[]> {
    const listas = await Promise.all(pacotes.map((p) => p.ferramentas?.() ?? Promise.resolve([])));
    return listas.flat();
  },
};

export function resumoDosPacotes() {
  return {
    operador: atlasConfig.operador,
    demonstracao,
    pacotes: pacotes.map((p) => ({ id: p.id, nome: p.nome, descricao: p.descricao })),
    recursos: [...new Set([...doPacote.recursos, ...(doPacote.provedoresCI().length ? ["esteira"] : []), ...(mapaDeChamados() ? ["chamados"] : []), ...(mapaDeChamados()?.encaminhar ? ["encaminhamentos"] : []), ...(temAlertas() ? ["grafana"] : []), ...(temDiario() ? ["diario"] : []), ...(temBriefing() ? ["briefing"] : []), ...(temFrentes() ? ["frentes"] : [])])],
    chamados: resumoDosChamados(),
    nomes: regrasDeNomeDoPacote(),
    pacote_atual: pacotes[0] ? { id: pacotes[0].id, nome: pacotes[0].nome } : null,
  };
}

/** O bloco "nomes:" do .atlas/pacote.yaml (regras de nome de cluster), cru: a interface soma às regras neutras e valida. */
function regrasDeNomeDoPacote(): unknown {
  try { const n = lerPacoteYaml(pastaDaMissao())?.nomes; return n && typeof n === "object" ? n : null; }
  catch { return null; }
}

/** Para a Ponte montar links de chamado sem saber o endereço: a base vem do pacote. Sem pacote, null. */
export function resumoDosChamados(): { url_modelo: string; prefixos: string[] } | null {
  const m = mapaDeChamados();
  if (m) return { url_modelo: m.url, prefixos: m.prefixos };
  const c = pacotes.find((p) => p.chamados)?.chamados;
  return c ? { url_modelo: c.url("{chave}"), prefixos: c.prefixos } : null;
}

/** O mapa de chamados da pasta do pacote desta instância (bloco chamados: do .atlas/pacote.yaml), ou null. */
function mapaDeChamados() {
  try { return lerMapaChamados(pastaDaMissao()); }
  catch (e: any) { console.error(`chamados: ${e.message}`); return null; }
}

/** Ações do time de demanda declaradas pelo pacote (demanda.projeto, vault). */
async function acoesDeDemanda(provs: ProvedorDef[]): Promise<AcaoExterna[]> {
  const pasta = pastaDaMissao();
  const out: AcaoExterna[] = [];
  const { lerMapaDemanda } = await import("./demanda/mapa.ts");
  let mapa = null;
  try { mapa = lerMapaDemanda(pasta); } catch (e: any) { console.error(`demanda: ${e.message}`); }
  if (mapa?.projeto) {
    const prov = provs.find((p) => p.id === mapa!.projeto!.provedor);
    if (!prov) console.error(`demanda: o provedor ${mapa.projeto.provedor} não está declarado na esteira`);
    else {
      const { acaoCriarProjeto } = await import("./demanda/projeto.ts");
      const { conferirDonoDoChamado } = await import("./demanda/dono.ts");
      out.push(acaoCriarProjeto(async () => ({ mapa: mapa!, provedor: prov, conferirDono: conferirDonoDoChamado })));
    }
  }
  try {
    const { lerMapaVault, acaoCriarSegredo } = await import("./demanda/vault.ts");
    const mv = lerMapaVault(pasta);
    if (mv) {
      const { conferirDonoDoChamado } = await import("./demanda/dono.ts");
      out.push(acaoCriarSegredo(async () => ({ mapa: mv, conferirDono: conferirDonoDoChamado })));
    }
  } catch (e: any) { console.error(`vault: ${e.message}`); }
  return out;
}

/** O pacote desta instância declara alertas do Grafana? */
function temAlertas(): boolean {
  try { return !!lerMapaAlertasSync(pastaDaMissao()); } catch (e: any) { console.error(`alertas: ${e.message}`); return false; }
}

/** O pacote desta instância declara o diário em Markdown? */
function temDiario(): boolean {
  try { return !!lerMapaDiario(pastaDaMissao()); } catch (e: any) { console.error(`diário: ${e.message}`); return false; }
}

/** Estações do núcleo que o pacote declara pelo mapa (briefing:, frentes:). */
function estacoesDoNucleo(): EstacaoDef[] {
  const out: EstacaoDef[] = [];
  try {
    const pasta = pastaDaMissao();
    if (lerMapaBriefingSync(pasta)) {
      out.push({ id: "briefing", nome: "Briefing", funcao: "resumo do dia às 07:30 em dias úteis", servico: "atlas-briefing", timer: "atlas-briefing" } as EstacaoDef);
      out.push({ id: "briefing-semanal", nome: "Fechamento da semana", funcao: "resumo da semana às sextas", servico: "atlas-briefing-weekly", timer: "atlas-briefing-weekly" } as EstacaoDef);
    }
    if (lerMapaFrentesSync(pasta)) out.push({ id: "frentes", nome: "Frentes e cobranças", funcao: "organiza frentes e rascunha cobranças em dias úteis", servico: "atlas-frentes", timer: "atlas-frentes" } as EstacaoDef);
  } catch (e: any) { console.error(`serviços agendados do núcleo: ${e.message}`); }
  return out;
}

function temBriefing(): boolean { try { return !!lerMapaBriefingSync(pastaDaMissao()); } catch { return false; } }
function temFrentes(): boolean { try { return !!lerMapaFrentesSync(pastaDaMissao()); } catch { return false; } }
