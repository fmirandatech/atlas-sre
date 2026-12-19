/**
 * Classificação de host (núcleo): ambiente, classe de autonomia e o modelo de
 * dados do inventário (atlas.hosts). Vale para qualquer pacote.
 *
 * Esta é a peça que decide se o Atlas pode agir num host:
 *   - Host que aparece em mais de uma fonte fica com o ambiente mais restritivo.
 *   - Host fora do inventário é tratado como produção (`classeDe`).
 *   - Host `protegido` (o pacote decide quais): o executor nunca age nele.
 *
 * As regras de cada ambiente (de onde vem o inventário, quais grupos viram cluster,
 * quais hosts são protegidos) ficam no pacote, ex.: nas regras do pacote.
 */

export type Ambiente = "prod" | "staging" | "dev";
export type Classe = "prod" | "nao-prod";

export interface HostInventario {
  hostname: string;
  ip: string | null;
  ambiente: Ambiente;
  classe: Classe;
  cluster: string;
  papel: string | null;
  grupos: string[];
  procedencia: string | null;          // managed | unmanaged (ansible) | kube | ssh-config
  protegido: boolean;
  protegido_motivo: string | null;
}

/** Ordem de restrição: o maior vence quando o host aparece em mais de um arquivo. */
const PESO: Record<Ambiente, number> = { dev: 0, staging: 1, prod: 2 };

export function maisRestritivo(a: Ambiente, b: Ambiente): Ambiente {
  return PESO[a] >= PESO[b] ? a : b;
}

export function classeDoAmbiente(amb: Ambiente | null | undefined): Classe {
  return amb === "staging" || amb === "dev" ? "nao-prod" : "prod";
}

/**
 * Classe de um host para o executor. Desconhecido conta como produção: na
 * dúvida o Atlas só lê e prepara.
 */
export function classeDe(h: Pick<HostInventario, "classe" | "protegido"> | undefined | null): Classe | "protegido" {
  if (!h) return "prod";
  if (h.protegido) return "protegido";
  return h.classe;
}
