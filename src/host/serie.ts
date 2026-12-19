/** Ficha do host: funções puras (testadas). */

export const HOSTNAME = /^[A-Za-z0-9][A-Za-z0-9-]{2,39}$/;

/** Reduz uma série a no máximo `max` pontos, guardando o pior valor de cada balde (pico não some). */
export function reduzirSerie(pontos: Array<[number, number]>, max = 200): Array<[number, number]> {
  if (pontos.length <= max) return pontos;
  const tam = Math.ceil(pontos.length / max);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < pontos.length; i += tam) {
    const balde = pontos.slice(i, i + tam);
    out.push(balde.reduce((a, b) => (b[1] > a[1] ? b : a)));
  }
  return out;
}

/** O host aparece no texto como palavra inteira (WEB01 não casa com WEB010). */
export const citaHost = (texto: string | null | undefined, host: string) =>
  new RegExp(`(^|[^A-Za-z0-9])${host.replace(/[-]/g, "\\-")}([^A-Za-z0-9]|$)`, "i").test(String(texto ?? ""));
