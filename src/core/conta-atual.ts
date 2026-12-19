/**
 * A conta que fez o pedido em andamento (informada pela entrada única), para os eventos e as
 * aprovações registrarem quem agiu. Fora de um pedido (missão em segundo plano, estação), null.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const armazem = new AsyncLocalStorage<string | null>();
export const comConta = <T>(conta: string | null, f: () => T): T => armazem.run(conta, f);
export const contaAtual = (): string | null => armazem.getStore() ?? null;
/** Roda fora de qualquer conta: trabalho de fundo (a fila de missões) não herda quem fez o pedido. */
export const semConta = <T>(f: () => T): T => armazem.run(null, f);
