/**
 * Autonomia das missões (18/11/2026): o equivalente aos modos do Claude Code, aplicado pelo portão.
 *  leitura        só ler e propor (o "plan mode" de antes: nada muda no ambiente)
 *  plano          planejar primeiro: fase de plano só lendo; o operador aprova o plano; depois cada ação
 *  propoe         propor ações: o operador aprova cada uma
 *  auto-nao-prod  automático fora de produção: o que está na lista branca, em host não produtivo do
 *                 inventário, é aprovado sozinho; o resto pede como em "propoe"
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
  "auto-nao-prod": "pergunta antes de mudar; SSH automático fora de produção (legado)",
};

/** Valor antigo sem efeito próprio vira "propoe". */
export const normalizarAutonomia = (a: string | null | undefined) =>
  a === "executa-nao-prod" ? "propoe" : a && a in AUTONOMIAS ? a : "leitura";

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

// ---- automático fora de produção -------------------------------------------------------------

export interface ConfigAutomatico { ligado: boolean; catalogo: boolean; comandos: string[] }
export const PADRAO_AUTOMATICO: ConfigAutomatico = {
  ligado: false,
  catalogo: true,
  comandos: [
    "^docker builder prune -f$",
    "^docker container prune -f$",
    "^docker image prune -f$",
    "^journalctl --vacuum-time=\\d{1,2}d$",
    "^crictl rmi --prune$",
  ],
};

/** Valida a seção vinda da tela: regra ancorada (^...$), compila, sem coringa solto. */
export function validarAutomatico(b: any): ConfigAutomatico {
  const comandos = (Array.isArray(b?.comandos) ? b.comandos : String(b?.comandos ?? "").split("\n"))
    .map((s: string) => String(s).trim()).filter(Boolean);
  if (comandos.length > 40) throw new Error("no máximo 40 regras");
  for (const r of comandos) {
    if (!r.startsWith("^") || !r.endsWith("$")) throw new Error(`a regra precisa começar com ^ e terminar com $: ${r}`);
    if (/\.\*|\.\+/.test(r)) throw new Error(`regra larga demais (.* ou .+ não são aceitos): ${r}`);
    try { new RegExp(r); } catch { throw new Error(`regra inválida: ${r}`); }
  }
  return { ligado: !!b?.ligado, catalogo: b?.catalogo !== false, comandos };
}

const ENCADEAMENTO = /[;&|`\n]|\$\(|>|</;

export interface PedidoAutomatico {
  classeHost: string;            // prod | nao-prod | protegido | desconhecido
  noInventario: boolean;
  comando?: string;              // ssh
  catalogo?: boolean;            // ação do catálogo fechado
  primeiroAcessoLeitura?: boolean;
}

/** Aprovar sozinho? Só em host não produtivo do inventário, com regra exata. Na dúvida, não. */
export function decidirAutomatico(p: PedidoAutomatico, cfg: ConfigAutomatico): { ok: boolean; regra?: string; motivo: string } {
  if (!cfg.ligado) return { ok: false, motivo: "aprovação automática desligada na Configuração" };
  if (!p.noInventario) return { ok: false, motivo: "host fora do inventário" };
  if (p.classeHost !== "nao-prod") return { ok: false, motivo: `host ${p.classeHost === "prod" ? "de produção" : p.classeHost}` };
  if (p.primeiroAcessoLeitura) return { ok: true, regra: "primeiro acesso de leitura em host não produtivo", motivo: "leitura" };
  if (p.catalogo) return cfg.catalogo ? { ok: true, regra: "ação do catálogo fechado", motivo: "catálogo" } : { ok: false, motivo: "catálogo fora do automático" };
  const c = String(p.comando ?? "").trim();
  if (!c || ENCADEAMENTO.test(c)) return { ok: false, motivo: "comando com encadeamento ou redirecionamento" };
  for (const r of cfg.comandos) {
    try { if (new RegExp(r).test(c)) return { ok: true, regra: r, motivo: "lista branca" }; } catch { /* regra inválida não aprova */ }
  }
  return { ok: false, motivo: "comando fora da lista branca" };
}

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
