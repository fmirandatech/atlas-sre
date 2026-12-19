/**
 * Temas embutidos: cada ui/src/temas/<id>/tema.yaml entra no pacote da interface já convertido
 * em dados na construção (plugin temaYaml em ui/vite.config.ts, que também recusa a construção
 * se um deles não passar no validador). Aqui eles passam de novo pelo validador, que resolve a
 * herança. Só o Vite entende o import.meta.glob: os testes leem os arquivos direto do disco.
 */
import { resolverEmbutidos } from "../../../src/temas/tema.ts";
import { CATALOGO_BASE } from "../vocabulario.ts";

const arquivos = import.meta.glob<unknown>("./*/tema.yaml", { eager: true, import: "default" });
const lidos = Object.fromEntries(Object.entries(arquivos).map(([caminho, dados]) => [caminho.split("/")[1], dados]));

export const { temas: TEMAS_EMBUTIDOS, recusados: EMBUTIDOS_RECUSADOS } = resolverEmbutidos(lidos, Object.keys(CATALOGO_BASE));
