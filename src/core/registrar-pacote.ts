/**
 * Registrar um pacote para uma pasta (plano 7): a mesma regra para a entrada, o Imediato e a Configuração.
 * Confere a pasta, gera o pacote.yaml pela sugestão (sem sobrescrever o que existe), põe o pacote atrás da
 * entrada e grava o registro. A ativação (banco e serviços) é o provisionador: ativarPacote.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { gravarRegistro, lerRegistro, novoPacote, validarPastaDoPacote, type PacoteDoRegistro } from "../registro.ts";
import { escreverPacoteYaml, sugerirPacote } from "./sugestao.ts";

/** O caminho como a pessoa digita: sem espaços nas pontas, ~ vira o HOME, sem barra no fim. Pura. */
export function caminhoDigitado(pasta: string, home: string): string {
  let p = String(pasta ?? "").trim();
  if (p === "~" || p.startsWith("~/")) p = home + p.slice(1);
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

export function registrarPacote(entrada: { registro: string; home: string; raizAtlas: string; pasta: string; nome?: string; id?: string; portaLivre?: (n: number) => boolean }): PacoteDoRegistro {
  const o = { ...entrada, pasta: caminhoDigitado(entrada.pasta, entrada.home) };
  const regs = lerRegistro(o.registro);
  const motivo = validarPastaDoPacote(o.pasta, regs, { home: o.home, raizAtlas: o.raizAtlas });
  if (motivo) throw new Error(motivo);
  const s = sugerirPacote(o.pasta);
  const nome = String(o.nome ?? "").trim() || s.nome;
  const pacote: PacoteDoRegistro = { ...novoPacote(regs, { nome, pasta: o.pasta, id: o.id || undefined }, o.portaLivre), atras_da_entrada: true };
  if (!existsSync(join(o.pasta, ".atlas", "pacote.yaml"))) escreverPacoteYaml(o.pasta, stringifyYaml({ ...(parseYaml(s.yaml) ?? {}), nome }), false);
  gravarRegistro([...regs, pacote], o.registro);
  return pacote;
}

/** Pede ao systemd o provisionador do pacote (banco, usuário e serviços). */
export async function ativarPacote(id: string, systemctl: (a: string[]) => Promise<string>): Promise<void> {
  await systemctl(["start", "--no-block", `atlas-provisionar@${id}.service`]);
}

/** O estado da ativação, pelo arquivo que o provisionador grava. */
export function estadoDaAtivacao(segredos: string, id: string): { passo: string; ok: boolean; erro?: string } | null {
  try { return JSON.parse(readFileSync(join(segredos, `provisionar-${id}.json`), "utf8")); } catch { return null; }
}
