/**
 * Vocabulário das páginas da entrada (login e boas-vindas). Elas são HTML e JS servidos direto,
 * fora do pacote do Vite, então o texto com termo de tema chega assim:
 *  - no HTML, cada texto é um marcador {{chave}}, trocado aqui pela frase já escapada;
 *  - o JS lê as frases de um bloco <script type="application/json" id="vocabulario"> (só dados:
 *    a CSP não deixa script em linha rodar, e nem precisa), que sai do marcador {{vocabulario}}.
 * As chaves são as "entrada.*", "papeis.*" e "agente.*" do catálogo da interface (ui/src/vocabulario.ts); o
 * tema sobrepõe as que quiser, como na interface. Tema desconhecido ou ausente cai no padrão.
 */
import { CATALOGO_BASE, preencher } from "../../ui/src/vocabulario.ts";
import { embutidosDoDisco } from "../temas/servidor.ts";
import type { Tema } from "../temas/tema.ts";

const TEMA_DE_QUEDA = "padrao";
/** As chaves que as páginas da entrada usam: as delas e as descrições dos papéis (as mesmas da Central). */
const PREFIXOS = ["entrada.", "papeis.", "agente."];

/** Os temas embutidos: o mesmo leitor (e o mesmo cache) de src/temas/servidor.ts. */
const temasEmbutidos = (): Record<string, Tema> => embutidosDoDisco();

/**
 * Os textos das páginas da entrada no tema pedido: recebe o tema já resolvido (o que o servidor
 * tem) ou o id de um tema embutido. Sem tema, ou com um id que não existe, usa o padrão.
 */
export function textosDaEntrada(tema?: Tema | string | null): Record<string, string> {
  const escolhido = typeof tema === "string" || !tema ? temasEmbutidos()[tema || TEMA_DE_QUEDA] ?? temasEmbutidos()[TEMA_DE_QUEDA] : tema;
  const sobreposicao = escolhido?.vocabulario ?? {};
  const textos: Record<string, string> = {};
  for (const [chave, frase] of Object.entries(CATALOGO_BASE)) {
    if (!PREFIXOS.some((p) => chave.startsWith(p))) continue;
    textos[chave] = Object.hasOwn(sobreposicao, chave) ? sobreposicao[chave] : frase;
  }
  return textos;
}

const escaparHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Troca os marcadores de uma página: {{chave}} pela frase escapada (chave desconhecida fica como
 * está, para o erro aparecer) e {{vocabulario}} pelo bloco JSON que o JS da página lê. Pura.
 */
export function traduzirPagina(html: string, textos: Record<string, string>): string {
  // "<" vira \u003c no JSON: nenhuma frase consegue fechar o bloco de dados.
  const json = JSON.stringify(textos).replace(/</g, "\\u003c");
  return html
    // Substituição sempre por função: uma frase com $', $` ou $& entra literal (num texto de troca,
    // o replace os trataria como "o resto da página", "o começo" e "o achado").
    .replace("{{vocabulario}}", () => `<script type="application/json" id="vocabulario">${json}</script>`)
    .replace(/\{\{([a-z0-9-]+(?:\.[a-z0-9-]+)+)\}\}/g, (todo, chave: string) => (Object.hasOwn(textos, chave) ? escaparHtml(preencher(textos[chave])) : todo));
}
