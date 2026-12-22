/** The request for an update: a file, and the start of the service that reads it. */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { lerPedido, type Pedido } from "./regras.ts";
import { FIM, gravarJson, lerEstado, mudarEstado, pastaDoEstado, type Estado } from "./troca.ts";

export const SERVICO = "atlas-atualizar.service";
type Systemctl = (args: string[]) => Promise<string>;
const arquivo = (home: string) => join(pastaDoEstado(home), "pedido.json");

/** Read once: a request is never repeated by restarting the service. */
export function pegarPedido(home: string): Pedido | null {
  const f = arquivo(home);
  if (!existsSync(f)) return null;
  const t = readFileSync(f, "utf8"); rmSync(f);
  return lerPedido(JSON.parse(t));
}

const rodando = async (sc: Systemctl) => /ActiveState=(active|activating|deactivating|reloading)/.test(await sc(["show", SERVICO, "atlas-atualizar-retomar.service", "-p", "ActiveState"]));

/** The state as it really is: one that stopped without an end, and with nobody working on it, was interrupted. */
export async function estadoAtual(home: string, sc: Systemctl): Promise<Estado | null> {
  const e = lerEstado(home);
  if (!e || FIM.includes(e.fase) || Date.now() - Date.parse(e.atualizado) < 10_000 || await rodando(sc)) return e;
  return { ...e, fase: "falhou", erro: "a atualização foi interrompida antes de terminar; tente de novo" };
}

export async function pedir(home: string, versaoAtual: string, p: Pedido, sc: Systemctl): Promise<void> {
  lerPedido(p);
  if (await rodando(sc)) throw new Error("já há uma atualização em andamento");
  gravarJson(arquivo(home), p);
  mudarEstado(home, { fase: "conferindo", de: versaoAtual, para: p.para, quem: p.quem, inicio: new Date().toISOString(), erro: null, backup: null, missoes: undefined });
  try { await sc(["start", "--no-block", SERVICO]); }
  catch (e: any) { rmSync(arquivo(home), { force: true }); mudarEstado(home, { fase: "falhou", erro: `não consegui iniciar o atualizador: ${e.message}` }); throw new Error("não consegui iniciar o atualizador; rode ./instalar.sh uma vez, na pasta do Atlas"); }
}
