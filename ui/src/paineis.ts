/**
 * Catálogo dos painéis da Ponte e a Ponte padrão de cada papel (plano 9A). A Ponte é de cada pessoa:
 * o papel escolhe a ordem inicial, a pessoa pode montar a dela, e em cada pacote só aparece o painel
 * que tem fonte de dados ali. Puras.
 */
import type { Faixa } from "./layout-logica.ts";
import { t } from "./vocabulario.ts";
export interface DefPainel { id: string; nome: string; descricao: string; sempre?: boolean }

export const PAINEIS: DefPainel[] = [
  { id: "primeiros-passos", nome: "Primeiros passos", descricao: "o que falta para usar o Atlas de verdade (some quando termina)", sempre: true },
  { id: "aguardando", nome: "Aguardando você", descricao: "pedidos de permissão e aprovações (some quando não há)", sempre: true },
  { id: "iniciativas", get nome() { return t("paineis.iniciativas.nome"); }, descricao: "o que os agentes sugerem investigar (some quando não há)", sempre: true },
  { id: "entregas", get nome() { return t("paineis.entregas.nome"); }, descricao: "os branches e MRs que os agentes estão entregando (some quando não há)", sempre: true },
  { id: "carga", get nome() { return t("paineis.carga.nome"); }, descricao: "o que cada agente está fazendo, o que espera você e o custo da semana (some sem missões)", sempre: true },
  { id: "missoes", nome: "Missões", get descricao() { return t("paineis.missoes.descricao"); }, sempre: true },
  { id: "transmissao", nome: "Atividade recente", descricao: "os últimos passos dos agentes, ao vivo", sempre: true },
  { id: "alertas", nome: "Alertas", descricao: "alertas e casos abertos (precisa de alertas no pacote)" },
  { id: "frota", get nome() { return t("paineis.frota.nome"); }, get descricao() { return t("paineis.frota.descricao"); } },
  { id: "astrometria", get nome() { return t("paineis.astrometria.nome"); }, descricao: "o mapa de ambientes, clusters e hosts (precisa de inventário)" },
  { id: "saude", nome: "Saúde dos clusters", descricao: "telemetria por cluster (precisa de inventário)" },
  { id: "esteira", nome: "Esteira", descricao: "pipelines de CI que quebraram" },
  { id: "comunicacoes", nome: "Comunicações", descricao: "frentes de trabalho e cobranças" },
  { id: "prs-revisar", nome: "PRs para você revisar", descricao: "pedidos de revisão esperando você (precisa de repositório no GitHub ou GitLab)" },
  { id: "prs-parados", nome: "PRs parados", descricao: "PRs prontos e abertos há 2 dias ou mais (precisa de repositório)" },
  { id: "prs-meus", nome: "Os seus PRs", descricao: "os PRs abertos por você, com o estado do CI (precisa de repositório)" },
  { id: "ci", nome: "CI do branch principal", descricao: "as últimas execuções do CI no branch principal (precisa de repositório)" },
  { id: "sprint", nome: "Sprint", descricao: "as issues da milestone atual atribuídas a você (precisa de repositório)" },
];

/** Os painéis que o repositório do pacote libera (o /sobre informa o provedor reconhecido). */
export function paineisDoRepositorio(repo: { provedor: string; url: string } | null | undefined): string[] {
  return repo?.provedor ? ["prs-revisar", "prs-meus", "prs-parados", "ci", "sprint"] : [];
}

export const PAPEIS = [
  { id: "devops", nome: "DevOps / SRE", descricao: "alertas, saúde dos ambientes, pipelines e incidentes" },
  { id: "dev", nome: "Desenvolvedor", descricao: "PRs para revisar, os seus PRs, o CI e as tarefas da sprint" },
  { id: "techlead", nome: "Tech lead", get descricao() { return t("papeis.techlead.descricao"); } },
  { id: "arquiteto", nome: "Arquiteto", descricao: "decisões de arquitetura, mudanças de impacto e dependências" },
  { id: "gerente", nome: "Gerente", descricao: "o resumo da semana, o que envelhece, incidentes e custo" },
  { id: "outro", nome: "Outro", get descricao() { return t("papeis.outro.descricao"); } },
];

export const PADRAO: Record<string, string[]> = {
  devops: ["primeiros-passos", "aguardando", "iniciativas", "alertas", "frota", "astrometria", "esteira", "saude", "missoes", "comunicacoes", "transmissao"],
  dev: ["primeiros-passos", "aguardando", "iniciativas", "entregas", "prs-revisar", "prs-meus", "ci", "sprint", "missoes", "transmissao"],
  techlead: ["primeiros-passos", "aguardando", "iniciativas", "entregas", "carga", "prs-parados", "prs-revisar", "ci", "missoes", "transmissao"],
  arquiteto: ["primeiros-passos", "aguardando", "iniciativas", "prs-revisar", "astrometria", "missoes", "transmissao"],
  gerente: ["primeiros-passos", "aguardando", "comunicacoes", "alertas", "missoes", "transmissao"],
  outro: ["primeiros-passos", "aguardando", "iniciativas", "missoes", "transmissao"],
};

/** Os painéis da Ponte, em ordem: a lista salva (ou a do papel), só os conhecidos e com fonte neste pacote. */
export function ponteEfetiva(papel: string | null | undefined, salva: string[] | null | undefined, disponiveis: Set<string>): string[] {
  const base = salva?.length ? salva : PADRAO[papel && PADRAO[papel] ? papel : "outro"];
  const visto = new Set<string>();
  return base.filter((id) => {
    const p = PAINEIS.find((x) => x.id === id);
    if (!p || visto.has(id)) return false;
    visto.add(id);
    return p.sempre || disponiveis.has(id);
  });
}

/** Quantos painéis de meia largura cabem lado a lado em cada faixa (no ultra, uma coluna a mais). */
const POR_LINHA: Record<Faixa, number> = { tel: 1, tab: 2, mesa: 3, larga: 3, ultra: 4 };
/** A classe da grade para n painéis numa linha (c3 é um quarto, c4 um terço, c6 a metade). */
const CLASSE: Record<number, string> = { 1: "c12", 2: "c6", 3: "c4", 4: "c3" };

/**
 * Divide n painéis em linhas de até `max`, o mais iguais possível, com as linhas menores no
 * começo: com até 3 por linha, 4 viram 2+2 e 5 viram 2+3, sem deixar um sozinho quando dá.
 */
function partir(n: number, max: number): number[] {
  const linhas = Math.ceil(n / max), base = Math.floor(n / linhas), sobra = n % linhas;
  return Array.from({ length: linhas }, (_, i) => base + (i >= linhas - sobra ? 1 : 0));
}

/**
 * A largura dos painéis de meia largura, pela ordem da Ponte: os vizinhos seguidos dividem a linha
 * (2 lado a lado, 3 em terços, 4 em quartos no ultra), e um sozinho ocupa a linha inteira. No tel
 * todos ocupam a linha inteira; no tab, ficam em pares. Os outros painéis não entram, menos no ultra,
 * onde todos entram nas colunas. Pura.
 */
export function larguras(ordem: string[], meia: Set<string>, faixa: Faixa = "mesa"): Record<string, string> {
  const out: Record<string, string> = {};
  let grupo: string[] = [];
  const fechar = () => {
    let i = 0;
    for (const n of partir(grupo.length, POR_LINHA[faixa])) { for (const id of grupo.slice(i, i + n)) out[id] = CLASSE[n]; i += n; }
    grupo = [];
  };
  // No ultra, todo painel entra nas colunas: um painel de largura inteira esticaria por 2.500 px ou mais.
  const emColunas = (id: string) => faixa === "ultra" || meia.has(id);
  for (const id of ordem) { if (emColunas(id)) grupo.push(id); else if (grupo.length) fechar(); }
  if (grupo.length) fechar();
  return out;
}

/** As larguras contando só os painéis que aparecem: um painel vazio (que some) não separa nem acompanha vizinhos. Pura. */
export function largurasVisiveis(ordem: string[], meia: Set<string>, vazios: Set<string>, faixa: Faixa = "mesa"): Record<string, string> {
  return larguras(ordem.filter((id) => !vazios.has(id)), meia, faixa);
}
