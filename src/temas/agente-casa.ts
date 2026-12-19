/**
 * O nome do agente da casa (id "imediato", no pacote Atlas) nos textos do servidor: o mesmo que a
 * tela mostra no tema da instalação (tema: no atlas.config.yaml geral), pela chave agente.casa.nome
 * do vocabulário (padrão "Copiloto", console "Imediato"). O id, a rota e o nome do arquivo do
 * agente não mudam. Nunca lança: sem tema legível, vale o tema inicial.
 */
import { textosDaEntrada } from "../entrada/vocabulario.ts";
import { temaDaInstalacao } from "./servidor.ts";
import { lerTemaDaInstalacao } from "../config.ts";
import type { Tema } from "./tema.ts";

/** Uma frase do vocabulário no tema dado (ou no da instalação). */
export function fraseDaInstalacao(chave: "agente.casa.nome" | "agente.casa.boas-vindas", tema?: Tema | string | null): string {
  let t: Tema | string | null = tema ?? null;
  if (tema === undefined) { try { t = temaDaInstalacao(lerTemaDaInstalacao()); } catch { t = null; } }
  return textosDaEntrada(t)[chave];
}

export const nomeDoAgenteDaCasa = (tema?: Tema | string | null) => fraseDaInstalacao("agente.casa.nome", tema);

/**
 * Os modelos da casa (src/casa) trazem {{agente.casa.nome}} onde vai o nome; a instalação troca ao
 * copiar para ~/.local/share/atlas/casa. Pura.
 */
export function preencherModeloDaCasa(texto: string, nome: string): string {
  return texto.split("{{agente.casa.nome}}").join(nome);
}
