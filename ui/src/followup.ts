/** Leitura do resultado de uma missão de follow-up de chamado: seções "## Título" e blocos copiáveis. Pura, testada. */
/** Seções do resultado ("## Título" → texto), para a tela de decisão. Pura, testada. */
export function secoesDoFollowup(resultado: string): Record<string, string> {
  const out: Record<string, string> = {};
  const partes = resultado.split(/^##\s+/m).slice(1);
  for (const p of partes) {
    const [cab, ...resto] = p.split("\n");
    const nome = cab.trim().toLowerCase()
      .replace(/^para comentar.*$/, "comentar").replace(/^mensagem de teams.*$/, "teams")
      .replace(/^pr[oó]ximo passo.*$/, "proximo").replace(/^situa[cç][aã]o.*$/, "situacao")
      .replace(/^(decis[aã]o|encaminhar ou fechar).*$/, "decisao");
    out[nome] = resto.join("\n").trim();
  }
  return out;
}

/** Os blocos copiáveis de um resultado de follow-up (```jira e ```teams). */
export function blocosDoFollowup(resultado: string): { jira: string | null; teams: string | null } {
  const bloco = (tipo: string) => resultado.match(new RegExp("```" + tipo + "\\s*\\n([\\s\\S]*?)```"))?.[1].trim() || null;
  return { jira: bloco("jira"), teams: bloco("teams") };
}
