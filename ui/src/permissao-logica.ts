/**
 * O "permitir sempre" de um cartão: o nome do botão, o que ele libera e por quanto tempo. Sai das sugestões
 * que o core já normalizou (src/core/harness.ts, sugestoesDoSempre): "localSettings" fica gravado no projeto,
 * "session" vale só na missão. A regra de um comando costuma ser mais ampla que o pedido, por isso aparece. Puras.
 */
const lista = (xs: string[]) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`;

function efeito(s: any): string {
  if (s?.type === "addRules") return `libera ${lista((s.rules ?? []).map((r: any) => r.ruleContent ? `${r.toolName}(${r.ruleContent})` : String(r.toolName)))}`;
  if (s?.type === "setMode" && s.mode === "acceptEdits") return "aceita, sem perguntar, todas as edições de arquivo e os comandos rm, rmdir, mv, cp, mkdir, touch e sed dentro da pasta em que o agente trabalha";
  if (s?.type === "setMode") return `muda para o modo "${s.mode}" do Claude Code`;
  if (s?.type === "addDirectories") return `libera o acesso ${s.directories?.length > 1 ? "às pastas" : "à pasta"} ${lista(s.directories ?? [])}`;
  return `aplica a regra do Claude Code: ${JSON.stringify(s).slice(0, 200)}`;
}

export interface OpcaoSempre { botao: string; efeito: string; alcance: string }

export function opcaoSempre(a: { categoria?: string; sugestoes?: any }): OpcaoSempre | null {
  if (a.categoria !== "harness" || !Array.isArray(a.sugestoes) || !a.sugestoes.length) return null;
  const ficam = a.sugestoes.filter((s) => s.destination !== "session"), daMissao = a.sugestoes.filter((s) => s.destination === "session");
  const texto = (l: any[]) => l.map(efeito).join("; ");
  if (!ficam.length) return {
    botao: daMissao.every((s) => s.type === "setMode" && s.mode === "acceptEdits") ? "aceitar edições nesta missão" : "permitir nesta missão",
    efeito: texto(daMissao), alcance: "Não fica gravado: a próxima missão pergunta de novo.",
  };
  return {
    botao: "permitir sempre neste pacote", efeito: texto(ficam),
    alcance: `Fica gravado no arquivo .claude/settings.local.json da pasta do pacote e vale para as próximas missões e para o Claude Code no seu terminal. Para desfazer, apague a regra nesse arquivo.${daMissao.length ? ` Só nesta missão, também ${texto(daMissao)}.` : ""}`,
  };
}

/** Mensageiro cards need what the person chose or edited on them: no keyboard shortcut decides them. */
export const atalhoDecide = (a: { categoria?: string | null }) => !String(a.categoria ?? "").startsWith("mensageiro-");

export function teclasDoCartao(a: { categoria?: string; sugestoes?: any }): string {
  if (!atalhoDecide(a)) return "";
  const s = opcaoSempre(a);
  return `teclas: 1 ${a.categoria === "harness" ? "permitir uma vez" : "aprovar"}${s ? ` · 2 ${s.botao}` : ""} · 3 negar`;
}
