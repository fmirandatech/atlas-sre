/**
 * Leitura do tema.yaml: limite de tamanho, YAML sem alias (sem expansão) e sem tipos além dos
 * básicos, e então o validador de tema.ts. Pura (usa só a biblioteca yaml): o servidor lê os temas
 * do usuário com ela, e a construção da interface lê os embutidos (ui/vite.config.ts).
 */
import { parse as lerYaml } from "yaml";
import { LIMITE_ARQUIVO, validarTema, type OpcoesValidar, type Problema, type Resultado } from "./tema.ts";

/** Lê o texto de um tema.yaml: limite de tamanho, sem alias (expansão), sem tipos estranhos. */
export function lerTemaYaml(texto: string): { ok: true; dados: unknown } | { ok: false; erros: Problema[] } {
  if (typeof texto !== "string") return { ok: false, erros: [{ campo: "arquivo", motivo: "não é texto" }] };
  if (texto.length > LIMITE_ARQUIVO) return { ok: false, erros: [{ campo: "arquivo", motivo: `grande demais (limite de ${LIMITE_ARQUIVO / 1024} KiB)` }] };
  try {
    return { ok: true, dados: lerYaml(texto, { maxAliasCount: 0, schema: "core", uniqueKeys: true, logLevel: "error" }) };
  } catch (e) {
    const msg = e instanceof Error ? e.message.split("\n")[0] : String(e);
    return { ok: false, erros: [{ campo: "arquivo", motivo: `YAML inválido: ${msg}` }] };
  }
}

/** Lê e valida o texto de um tema.yaml de uma vez. */
export function validarTemaYaml(texto: string, opcoes: OpcoesValidar = {}): Resultado {
  const lido = lerTemaYaml(texto);
  return lido.ok ? validarTema(lido.dados, opcoes) : { ok: false, erros: lido.erros, avisos: [] };
}
