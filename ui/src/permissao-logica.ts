/**
 * O que o "permitir sempre neste pacote" vai gravar, a partir das sugestões do harness. O cartão mostra
 * isto antes do clique, porque a regra costuma ser mais ampla do que o pedido: num comando, vale para as
 * variações dele; numa edição, o que o harness sugere é aceitar todas. Pura.
 */
const lista = (xs: string[]) => xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} e ${xs.at(-1)}`;

export function efeitoDoSempre(sugestoes: any[]): string {
  return sugestoes.map((s) => {
    if (s?.type === "addRules") return `libera ${lista((s.rules ?? []).map((r: any) => r.ruleContent ? `${r.toolName}(${r.ruleContent})` : String(r.toolName)))}`;
    if (s?.type === "setMode" && s.mode === "acceptEdits") return "aceita TODAS as edições de arquivo na pasta do pacote, não só esta";
    if (s?.type === "setMode") return `muda para o modo "${s.mode}" do Claude Code`;
    if (s?.type === "addDirectories") return `libera o acesso ${s.directories?.length > 1 ? "às pastas" : "à pasta"} ${lista(s.directories ?? [])}`;
    return `aplica a regra do Claude Code: ${JSON.stringify(s).slice(0, 200)}`;
  }).join("; ");
}
