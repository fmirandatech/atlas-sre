/**
 * Abas da Configuração. As do núcleo existem em todo pacote; as que dependem do pacote (SSH, kubeconfigs,
 * inventário, histórico de mudanças) só aparecem quando ele declara o recurso "configuracao".
 * Pacotes, Integrações e Contas são só do administrador. A Tripulação virou estação do menu (#tripulacao); Contas só existe atrás da entrada. Pura.
 */
import { CORTES } from "./layout-logica.ts";
import { t } from "./vocabulario.ts";

export const ABAS: { id: string; nome: string; doPacote?: boolean }[] = [
  { id: "ssh", nome: "Conexões SSH", doPacote: true }, { id: "kube", nome: "Kubeconfigs", doPacote: true }, { id: "inventario", nome: "Inventário", doPacote: true },
  { id: "squads", nome: "Squads" }, { id: "repositorios", nome: "Repositórios" },
  { id: "pacotes", nome: "Pacotes" }, { id: "integracoes", nome: "Integrações" }, { id: "atlas", nome: "Atlas" }, { id: "estacoes", get nome() { return t("configuracao.abas.estacoes"); } }, { id: "historico", nome: "Histórico", doPacote: true },
];

export function abasVisiveis(o: { recursos: string[]; admin: boolean; entrada: boolean }) {
  const doPacote = o.recursos.includes("configuracao");
  return [
    ...ABAS.filter((a) => (!a.doPacote || doPacote) && (!["pacotes", "integracoes"].includes(a.id) || o.admin)),
    ...(o.entrada && o.admin ? [{ id: "contas", nome: "Contas" }] : []),
    ...(o.entrada ? [{ id: "terminais", get nome() { return t("terminais.aba"); } }] : []),
  ];
}

/** Abas que viraram estação: o link antigo (#configuracao?aba=X) vai para a estação nova, ou null. */
export function rotaNova(rota: string): string | null {
  const [base, q] = rota.split("?");
  if (base !== "configuracao") return null;
  return new URLSearchParams(q ?? "").get("aba") === "tripulacao" ? "tripulacao" : null;
}

/**
 * Configuração › SSH: abaixo da mesa (1200 px) a árvore e o detalhe ficam um embaixo do outro,
 * então escolher um host (ou abrir um formulário) precisa rolar até o detalhe. Tocar num grupo
 * também abre e fecha a lista dele, e rolar tiraria a lista da vista: aí não rola.
 */
export function rolarAoDetalhe(tipo: string | null | undefined, largura: number): boolean {
  return !!tipo && tipo !== "grupo" && largura < CORTES.mesa;
}
