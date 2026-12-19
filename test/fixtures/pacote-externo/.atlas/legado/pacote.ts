// Pacote de teste carregado de uma pasta externa: importa o núcleo pelo #atlas, como o legado faz.
import { carregarPacotes } from "#atlas/core/pacote.ts";

export const carregarDoNucleo = carregarPacotes;
export default { id: "externo", nome: "Pacote externo de teste", descricao: "fixture" };
