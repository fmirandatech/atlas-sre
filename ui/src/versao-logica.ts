/** The progress of an update, for the screen. Pure. The phases are the ones of src/atualizar/troca.ts. */
export type Fase = "conferindo" | "baixando" | "preparando" | "esperando" | "copiando" | "trocando" | "testando" | "voltando" | "pronto" | "falhou" | "voltou" | "ajuda";
export type Fim = "pronto" | "falhou" | "voltou" | "ajuda";
export type Situacao = "feito" | "agora" | "falta";

const PASSOS = ["conferindo", "baixando", "preparando", "esperando", "copiando", "trocando", "testando"] as const;
export type Passo = (typeof PASSOS)[number];

/** The steps in order; waiting for missions only shows while it happens. */
export function passosDe(fase: Fase): { id: Passo; situacao: Situacao }[] {
  const aqui = PASSOS.indexOf(fase as Passo);
  return PASSOS.map((id, i): { id: Passo; situacao: Situacao } => ({ id, situacao: fase === "pronto" || i < aqui ? "feito" : i === aqui ? "agora" : "falta" }))
    .filter((p) => p.id !== "esperando" || fase === "esperando");
}
export const emAndamento = (f: Fase) => !["pronto", "falhou", "voltou", "ajuda"].includes(f);
export const podeCancelar = (f: Fase) => ["conferindo", "baixando", "preparando", "esperando"].includes(f);
export const recente = (quando: string, agora = Date.now()) => agora - Date.parse(quando) < 24 * 3600_000;
/** What to answer to someone who asked to look for a new version: there is always an answer. */
export const respostaDaBusca = (v: { nova: { versao: string } | null; erro: string | null }): "falhou" | "achou" | "em-dia" => (v.erro ? "falhou" : v.nova ? "achou" : "em-dia");
/** What the version in the menu says besides the number. */
export const situacaoNoMenu = (v: { nova: { versao: string } | null; andamento: { fase: Fase } | null }): "atualizando" | "nova" | "em-dia" =>
  v.andamento && emAndamento(v.andamento.fase) ? "atualizando" : v.nova ? "nova" : "em-dia";
