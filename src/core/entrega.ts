/**
 * O que uma missão entregou, para a tela não dizer só "concluída" (17/11/2026):
 *  - execução: escreveu algo no mundo (GitLab, GitOps, Vault...) pelo portão, e tudo deu certo;
 *  - parcial: escreveu algo, mas teve passo negado, expirado ou com falha;
 *  - diagnóstico: terminou sem escrever nada (triagem, investigação, plano);
 *  - falhou: a missão falhou ou foi cancelada.
 * Pura, testada.
 */
export interface Execucao { ferramenta: string; entrega: string; alvo: string; ok: boolean; mensagem: string | null; url: string | null }
export interface Entrega { tipo: "execucao" | "parcial" | "diagnostico" | "falhou"; resumo: string; itens: Array<{ texto: string; url: string | null; ok: boolean }> }

export function calcularEntrega(estado: string, execucoes: Execucao[], negadas: number): Entrega {
  const itens = execucoes.map((e) => ({ texto: e.ok ? (e.mensagem ?? e.alvo) : `falhou: ${e.alvo}: ${e.mensagem ?? ""}`, url: e.url, ok: e.ok }));
  if (estado === "falhou" || estado === "cancelada") {
    return { tipo: "falhou", resumo: execucoes.some((e) => e.ok) ? "a missão parou no meio; parte foi feita (veja abaixo)" : "a missão parou sem concluir", itens };
  }
  const oks = execucoes.filter((e) => e.ok);
  if (!oks.length) {
    return { tipo: "diagnostico", resumo: negadas ? "nada foi alterado (você negou os passos de escrita)" : "nada foi alterado no ambiente; o chamado segue aberto", itens };
  }
  const conta = new Map<string, number>();
  for (const e of oks) conta.set(e.entrega, (conta.get(e.entrega) ?? 0) + 1);
  const resumo = [...conta].map(([k, n]) => (n > 1 ? `${n}× ${k}` : k)).join(", ");
  const parcial = negadas > 0 || oks.length < execucoes.length;
  return { tipo: parcial ? "parcial" : "execucao", resumo: parcial ? `${resumo}; ${execucoes.length - oks.length + negadas} passo(s) não feito(s)` : resumo, itens };
}
