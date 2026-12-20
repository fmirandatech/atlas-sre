/**
 * Harness nativo (plano 6A): o modo de permissão do Claude Code por missão e o texto do pedido de
 * permissão que aparece na Ponte. Puras.
 */
export type ModoHarness = "default" | "acceptEdits" | "plan" | "auto" | "bypassPermissions";

/** O modo do harness a partir da autonomia escolhida (e da fase, no "planejar primeiro"). */
export function modoDoHarness(autonomia: string | null | undefined, fase: string | null | undefined): ModoHarness {
  switch (autonomia) {
    case "leitura": return "plan";
    case "plano": return fase === "execucao" ? "default" : "plan";
    case "aceita-edicoes": return "acceptEdits";
    case "auto": return "auto";
    case "livre": return "bypassPermissions";
    default: return "default";
  }
}

const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}\n(… +${s.length - n} caracteres)` : s);

/** O que o operador lê no cartão: o comando, a diferença da edição ou o começo do arquivo novo. */
export function textoDoPedido(nome: string, e: Record<string, any>): string {
  if (nome === "Bash") return `$ ${String(e.command ?? "")}${e.description ? `\n# ${e.description}` : ""}`;
  if (nome === "Edit" || nome === "MultiEdit") {
    const edits = nome === "MultiEdit" ? (e.edits ?? []) : [{ old_string: e.old_string, new_string: e.new_string }];
    const partes = edits.slice(0, 20).map((x: any) => [
      ...String(x.old_string ?? "").split("\n").map((l: string) => `-${l}`),
      ...String(x.new_string ?? "").split("\n").map((l: string) => `+${l}`),
    ].join("\n"));
    return corta(`--- ${e.file_path}\n+++ ${e.file_path}\n${partes.join("\n@@\n")}`, 60000);
  }
  if (nome === "Write") {
    const linhas = String(e.content ?? "").split("\n");
    return `${e.file_path} (arquivo novo ou substituído, ${linhas.length} linhas)\n${linhas.slice(0, 60).map((l) => `+${l}`).join("\n")}${linhas.length > 60 ? `\n(… +${linhas.length - 60} linhas)` : ""}`;
  }
  return corta(`${nome} ${JSON.stringify(e)}`, 4000);
}

export const aceitaEdicoes = (sugestoes: any[]) => sugestoes.some((s) => s?.type === "setMode" && s.mode === "acceptEdits");

/**
 * As sugestões do harness para o "permitir sempre", como o Atlas as oferece e aplica. Só a regra é gravada no
 * projeto (settings.local.json); pasta e modo valem na sessão, como o harness sugere. O modo de aceitar edições
 * não vem de carona com uma regra de comando, e some quando o teto do agente não o permite. Pura.
 */
export function sugestoesDoSempre(sugestoes: any[], podeAceitarEdicoes: boolean): any[] {
  const temRegra = sugestoes.some((s) => s?.type === "addRules");
  return sugestoes
    .filter((s) => s?.type !== "setMode" || (!temRegra && (s.mode !== "acceptEdits" || podeAceitarEdicoes)))
    .map((s) => ({ ...s, destination: s.type === "addRules" ? "localSettings" : "session" }));
}
