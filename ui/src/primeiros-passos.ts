/**
 * Primeiros passos (plano 7): o que falta para a pessoa usar o Atlas de verdade. Cada passo se marca pelo
 * estado; o card some quando tudo está feito (ou ela dispensa). Pura.
 */
import { t } from "./vocabulario.ts";

export interface EstadoPassos {
  agente_conectado: boolean; pacotes_de_projeto: number; tripulacao: number; missoes: number;
  permissoes_respondidas: number; notificacoes: boolean; contas: number; admin: boolean; pacote: string;
}
export interface Passo { id: string; titulo: string; dica: string; feito: boolean; ir: string; imediato?: string }

export function passosFeitos(e: EstadoPassos): Passo[] {
  const casa = e.pacote === "atlas";
  const l: Passo[] = [
    { id: "agente", titulo: "Conecte o seu agente", dica: "o Claude Code com login, ou uma chave da API", feito: e.agente_conectado, ir: "/entrada/boas-vindas" },
    { id: "pacote", titulo: "Crie o pacote de um projeto", dica: "um pacote é o espaço de trabalho de uma pasta de projeto", feito: e.pacotes_de_projeto > 0, ir: "/entrada/boas-vindas", imediato: "Quero criar um pacote para um dos meus projetos." },
    ...(casa ? [] : [{ id: "tripulacao", titulo: t("primeiros-passos.equipe.titulo"), dica: "agentes prontos do catálogo, ou um seu", feito: e.tripulacao > 0, ir: "#tripulacao", imediato: t("primeiros-passos.equipe.pedido", { pacote: e.pacote }) }]),
    { id: "missao", titulo: t("primeiros-passos.missao.titulo"), dica: "por exemplo: \"me explique este projeto\"", feito: e.missoes > 0, ir: "#missoes" },
    { id: "permissao", titulo: "Responda um pedido de permissão", dica: "o que o agente pergunta aparece em \"Aguardando você\"; \"permitir sempre\" evita repetir", feito: e.permissoes_respondidas > 0, ir: "#missoes" },
    { id: "notificacoes", titulo: "Ative as notificações", dica: "para saber quando um agente precisa de você", feito: e.notificacoes, ir: "#notificacoes" },
    ...(e.admin ? [{ id: "convidar", titulo: "Convide alguém", dica: "cada pessoa com o seu usuário e os pacotes que pode ver", feito: e.contas > 1, ir: "#configuracao?aba=contas" }] : []),
  ];
  return l;
}
