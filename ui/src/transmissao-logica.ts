/**
 * Reabrir a transmissão ao vivo. O EventSource reconecta sozinho em queda de rede, mas desiste para
 * sempre (readyState CLOSED) quando a resposta é um erro HTTP, como quando o core reinicia e a entrada
 * responde 502. Aí o Atlas reabre, esperando cada vez mais, até 30 s. Puras.
 */
export const precisaReabrir = (readyState: number) => readyState === 2;
export const esperaParaReconectar = (tentativa: number) => Math.min(30000, 1000 * 2 ** tentativa);
