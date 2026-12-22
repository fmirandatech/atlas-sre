/**
 * Autonomia das missões (18/11/2026): o equivalente aos modos do Claude Code, aplicado pelo portão.
 *  leitura        só ler e propor (o "plan mode" de antes: nada muda no ambiente)
 *  plano          planejar primeiro: fase de plano só lendo; o operador aprova o plano; depois cada ação
 *  propoe         propor ações: o operador aprova cada uma
 * Funções puras, testadas.
 */

// Plano 6A: cada valor vira um modo de permissão do harness (harness.ts: modoDoHarness).
export const AUTONOMIAS: Record<string, string> = {
  propoe: "pergunta antes de mudar (padrão do Claude Code)",
  "aceita-edicoes": "aceita edições e comandos de arquivo, até rm; pergunta o resto (accept edits)",
  leitura: "só planeja, não muda nada (plan mode)",
  plano: "planeja, você aprova, depois executa (plan mode + aprovação)",
  auto: "o Claude decide o que perguntar (auto mode)",
  livre: "livre, sem perguntar (bypass permissions)",
};

/** Modes that no longer exist. Stored missions, agent files and cards may still carry them: they ask before changing. */
const RETIRED = new Set(["executa-nao-prod", "auto-nao-prod"]);
/** A retired mode becomes "propoe"; anything else is returned as it came. Pure. */
export const modoAtual = (a: string) => (RETIRED.has(a) ? "propoe" : a);

export const normalizarAutonomia = (a: string | null | undefined) => {
  const m = modoAtual(a ?? "");
  return Object.hasOwn(AUTONOMIAS, m) ? m : "leitura";
};

/** Pode mudar o ambiente agora? Na fase de plano, não (mesmo com autonomia de execução). */
export function podeEscrever(autonomia: string | null | undefined, fase: string | null | undefined): boolean {
  if (fase === "plano" || fase === "plano-pronto") return false;
  const a = normalizarAutonomia(autonomia);
  if (a === "plano") return fase === "execucao";
  return a !== "leitura";
}

// ---- planejar primeiro -----------------------------------------------------------------------

export const INSTRUCAO_PLANO = `

FASE DE PLANO (o operador escolheu "planejar primeiro"): investigue só lendo. Não execute nada que mude o ambiente; as ferramentas de escrita vão recusar nesta fase.
Termine com:
## Plano
Passos numerados. Para cada passo: o que faz, a ferramenta e os parâmetros exatos (host, comando, projeto...) e por quê.
## Riscos e o que fica de fora
O que pode dar errado, como desfazer, e o que não está no plano.
Depois disso, pare: o operador aprova o plano e você executa na mesma sessão.`;

/** Seção "## Plano" (até a próxima ## ou o fim); sem ela, o texto todo. */
export function extrairPlano(texto: string): string {
  const m = String(texto ?? "").match(/^##\s+Plano\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/mi);
  return (m?.[1] ?? texto ?? "").trim().slice(0, 8000);
}

export const mensagemPlanoAprovado = (ajustes: string | null) =>
  `Plano aprovado${ajustes ? ` com estes ajustes do operador:\n${ajustes}\n` : "."} Execute agora, passo a passo, na ordem do plano. Cada ação que muda o ambiente ainda passa pela aprovação do operador. Se algo sair do plano, pare e explique antes.`;

export const mensagemRefazerPlano = (obs: string) =>
  `O operador pediu outro plano: ${obs}\nContinue só lendo e entregue um novo "## Plano" e "## Riscos e o que fica de fora".`;

// ---- modelo e raciocínio ---------------------------------------------------------------------

export const PERFIS = ["rapido", "forte", "maximo"] as const;
export const ESFORCOS = ["low", "medium", "high", "max"] as const;
export const ROTULO_ESFORCO: Record<string, string> = { low: "baixo", medium: "médio", high: "alto", max: "máximo" };

export function validarPerfil(v: unknown): (typeof PERFIS)[number] | null {
  if (v == null || v === "") return null;
  if (!(PERFIS as readonly string[]).includes(String(v))) throw new Error(`modelo inválido: ${v}`);
  return v as any;
}
export function validarEsforco(v: unknown): (typeof ESFORCOS)[number] | null {
  if (v == null || v === "") return null;
  if (!(ESFORCOS as readonly string[]).includes(String(v))) throw new Error(`raciocínio inválido: ${v}`);
  return v as any;
}
