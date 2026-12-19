/**
 * O pacote Atlas, a sala de controle (plano 7): criado pela instalação, é onde o operador conversa com o
 * agente da casa (id imediato; o nome vem do tema da instalação) para configurar os outros pacotes. Pasta ~/.local/share/atlas/casa, id "atlas", atrás da entrada.
 * Idempotente: não duplica o registro nem sobrescreve arquivo que já existe.
 *
 *   node src/casa.ts            cria (ou confere) e imprime o id
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CAMINHO_REGISTRO, gravarRegistro, lerRegistro, novoPacote, type PacoteDoRegistro } from "./registro.ts";
import { nomeDoAgenteDaCasa, preencherModeloDaCasa } from "./temas/agente-casa.ts";

const MODELOS = join(dirname(fileURLToPath(import.meta.url)), "casa");
export const PASTA_CASA = join(homedir(), ".local", "share", "atlas", "casa");

/** Copia o modelo só se faltar, com o nome do agente da casa no tema da instalação ({{agente.casa.nome}}). */
function copiarSeFaltar(de: string, para: string, nome: string) {
  if (existsSync(para)) return;
  mkdirSync(dirname(para), { recursive: true });
  writeFileSync(para, preencherModeloDaCasa(readFileSync(de, "utf8"), nome));
}

export function criarCasa(o: { registro?: string; pastaCasa?: string; portaLivre?: (n: number) => boolean; nomeDoAgente?: string } = {}): PacoteDoRegistro {
  const registro = o.registro ?? CAMINHO_REGISTRO, pasta = o.pastaCasa ?? PASTA_CASA;
  const nome = o.nomeDoAgente ?? nomeDoAgenteDaCasa();
  copiarSeFaltar(join(MODELOS, "CLAUDE.md"), join(pasta, "CLAUDE.md"), nome);
  copiarSeFaltar(join(MODELOS, "pacote.yaml"), join(pasta, ".atlas", "pacote.yaml"), nome);
  copiarSeFaltar(join(MODELOS, "agentes", "imediato.md"), join(pasta, ".atlas", "agentes", "imediato.md"), nome);
  const regs = lerRegistro(registro);
  const ja = regs.find((r) => r.id === "atlas");
  if (ja) return ja;
  const p: PacoteDoRegistro = { ...novoPacote(regs, { id: "atlas", nome: "Atlas", pasta }, o.portaLivre), atras_da_entrada: true };
  mkdirSync(dirname(registro), { recursive: true, mode: 0o700 });
  gravarRegistro([...regs, p], registro);
  return p;
}

if (import.meta.filename === process.argv[1]) {
  const p = criarCasa();
  console.log(p.id);
}
