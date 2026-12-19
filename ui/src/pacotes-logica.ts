/** Textos da Configuração › Pacotes: o cartão de ativação e o estado de cada pacote. Puras. */
import { t } from "./vocabulario.ts";

export interface EstadoDoPacote { estado: string; provisionamento: { passo: string; ok: boolean; erro?: string; quando?: string } | null }

/** O que o Atlas vai fazer ao ativar, em frases para o cartão de confirmação. */
export function passosDaAtivacao(p: { id: string; nome: string; banco: string; porta_web: number; pasta: string }): string[] {
  return [
    `Criar no Postgres o banco ${p.banco} e o usuário ${p.banco}, que só enxerga esse banco (sem poder de administrador).`,
    `Guardar a senha desse usuário em ~/.config/atlas/secrets-${p.id}.env, só legível por você.`,
    `Aplicar o schema do Atlas no banco novo.`,
    `Instalar e ligar os serviços atlas-core@${p.id} e atlas-web@${p.id}; as missões rodam na pasta ${p.pasta}.`,
    t("pacotes.ativacao.abrir", { nome: p.nome, endereco: `http://127.0.0.1:${p.porta_web}/` }),
  ];
}

export function textoDoEstado(e: EstadoDoPacote): string {
  const pr = e.provisionamento;
  if (pr && !pr.ok) return `falhou em ${pr.passo}${pr.erro ? `: ${pr.erro}` : ""}`;
  if (e.estado === "active") return "no ar";
  if (pr && pr.passo !== "no ar") return `ativando: ${pr.passo}`;
  if (e.estado === "failed" || (pr?.passo === "no ar")) return "parado (o serviço caiu; veja o journal)";
  return "parado (ainda não ativado)";
}

export const ativacaoTerminou = (e: EstadoDoPacote) => (e.estado === "active" && e.provisionamento?.passo === "no ar") || e.provisionamento?.ok === false;

/** O acompanhamento de uma ativação pedida em `desde` termina só com um estado gravado depois disso. */
export const acompanhamentoTerminou = (e: EstadoDoPacote, desde: string) =>
  !!e.provisionamento?.quando && e.provisionamento.quando > desde && ativacaoTerminou(e);
