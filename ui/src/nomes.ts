/**
 * As regras de nome de cluster do pacote aberto (bloco "nomes:" do .atlas/pacote.yaml, pelo
 * /sobre), somadas às neutras do núcleo (src/core/regras-de-nome.ts). Antes de o /sobre chegar,
 * ou sem bloco no pacote, valem só as neutras.
 */
import { REGRAS_NEUTRAS, regrasDoPacote, type RegrasDeNome } from "../../src/core/regras-de-nome.ts";

let regras: RegrasDeNome = REGRAS_NEUTRAS;
let ultimo: unknown = undefined;

/** O main.tsx entrega aqui o bloco "nomes" do /sobre (o mesmo objeto não é revalidado). */
export function definirRegrasDeNome(bruto: unknown): void {
  if (bruto === ultimo) return;
  ultimo = bruto;
  regras = bruto ? regrasDoPacote(bruto) : REGRAS_NEUTRAS;
}

export const regrasDeNome = (): RegrasDeNome => regras;
