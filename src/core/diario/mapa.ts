/**
 * Mapa do diário em Markdown (bloco `diario:` do .atlas/pacote.yaml): a pasta dentro da pasta do
 * pacote, as subpastas de sessões e de chamados, as outras que a tela lê, o fuso, o nome do sistema
 * de chamados nos textos e, opcionalmente, o vault do Obsidian para o botão da tela.
 */
import { existsSync, realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { lerYamlDoPacote } from "../demanda/mapa.ts";

export interface MapaDiario {
  raiz: string; sessoes: string; chamados: string; leitura_extra: string[]; fuso: string; sistema: string;
  obsidian: { vault: string } | null; pasta_vault: string;
}

const SUB = /^[A-Za-zÀ-ÿ0-9 _.-]{1,80}$/;

export function lerMapaDiario(pasta: string): MapaDiario | null {
  const d = lerYamlDoPacote(pasta).diario;
  if (!d) return null;
  const erro = (m: string): never => { throw new Error(`.atlas/pacote.yaml: diario.${m}`); };
  const rel = String(d.pasta ?? "");
  if (!rel || rel.startsWith("/") || rel.split(/[\\/]/).some((x) => x === ".." || x === "")) erro("pasta precisa ser relativa, dentro da pasta do pacote");
  const base = realpathSync(pasta);
  const alvo = resolve(base, rel);
  // O ancestral que já existe mais fundo, pelo caminho real: uma raiz que ainda não existe embaixo de um symlink
  // para fora também é recusada.
  let existente = alvo;
  while (!existsSync(existente) && existente.startsWith(base + sep)) existente = resolve(existente, "..");
  const realExistente = existsSync(existente) ? realpathSync(existente) : existente;
  if (!(realExistente === base || realExistente.startsWith(base + sep)) || !alvo.startsWith(base + sep)) erro("pasta precisa ficar dentro da pasta do pacote (sem symlink para fora)");
  const raiz = existsSync(alvo) ? realpathSync(alvo) : resolve(realExistente, alvo.slice(existente.length + 1));
  if (!raiz.startsWith(base + sep)) erro("pasta precisa ficar dentro da pasta do pacote (sem symlink para fora)");
  if (existsSync(raiz) && !statSync(raiz).isDirectory()) erro("pasta não é um diretório");
  const sub = (v: unknown, padrao: string, campo: string) => { const x = String(v ?? padrao); if (!SUB.test(x) || x === "." || x === "..") erro(`${campo} inválido`); return x; };
  return {
    raiz, sessoes: sub(d.sessoes, "Sessoes", "sessoes"), chamados: sub(d.chamados, "Chamados", "chamados"),
    leitura_extra: (Array.isArray(d.leitura_extra) ? d.leitura_extra : []).map((x: unknown, i: number) => sub(x, "", `leitura_extra[${i}]`)),
    fuso: String(d.fuso ?? "America/Sao_Paulo"), sistema: String(d.sistema ?? "sistema de chamados"),
    obsidian: d.obsidian?.vault ? { vault: String(d.obsidian.vault) } : null,
    pasta_vault: rel.split(/[\\/]/).filter(Boolean).at(-1) ?? "",
  };
}

/** O caminho de um arquivo do diário, só se ficar dentro da raiz (pelo caminho real do que já existe). */
export function dentroDoDiario(m: MapaDiario, ...partes: string[]): string | null {
  const arq = resolve(m.raiz, ...partes);
  if (!arq.startsWith(m.raiz + sep)) return null;
  let dir = arq;
  while (dir.startsWith(m.raiz + sep) && !existsSync(dir)) dir = resolve(dir, "..");
  if (existsSync(dir) && dir !== m.raiz && !realpathSync(dir).startsWith(m.raiz + sep)) return null;
  void join;
  return arq;
}
