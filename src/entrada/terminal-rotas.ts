/**
 * O que a chave de um terminal alcança: uma lista fixa de rotas em /entrada/terminal/*, cada uma traduzida para uma
 * rota interna do core do pacote (src/core/terminal-rotas.ts), com a conta e o nome do terminal. Nada mais: responder
 * cartão, decidir plano, mudar modo, contas e /<id>/core/* não existem para a chave. Pura.
 */
export type RotaDoTerminal = { tipo: "eu" } | { tipo: "pacotes" } | { tipo: "core"; pacote: string; caminho: string };

const ID = "([a-z0-9][a-z0-9-]{0,40})", N = "(\\d{1,15})";
const LISTA: [string, RegExp, (m: RegExpMatchArray) => string][] = [
  ["GET", new RegExp(`^/entrada/terminal/pacotes/${ID}/agentes$`), () => "/interno/terminal/agentes"],
  ["GET", new RegExp(`^/entrada/terminal/pacotes/${ID}/missoes$`), () => "/interno/terminal/missoes"],
  ["GET", new RegExp(`^/entrada/terminal/pacotes/${ID}/missoes/${N}$`), (m) => `/interno/terminal/missoes/${m[2]}`],
  ["POST", new RegExp(`^/entrada/terminal/pacotes/${ID}/pedidos$`), () => "/interno/terminal/pedidos"],
  ["GET", new RegExp(`^/entrada/terminal/pacotes/${ID}/pedidos/${N}$`), (m) => `/interno/terminal/pedidos/${m[2]}`],
];

export function rotaDoTerminal(metodo: string, caminho: string): RotaDoTerminal | null {
  if (metodo === "GET" && caminho === "/entrada/terminal/eu") return { tipo: "eu" };
  if (metodo === "GET" && caminho === "/entrada/terminal/pacotes") return { tipo: "pacotes" };
  for (const [m, re, para] of LISTA) {
    const x = metodo === m ? caminho.match(re) : null;
    if (x) return { tipo: "core", pacote: x[1], caminho: para(x) };
  }
  return null;
}
