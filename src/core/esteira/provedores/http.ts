/** GET JSON com timeout, devolvendo também os cabeçalhos (paginação e totais). Nunca loga o token. */
import { ErroProvedor } from "../tipos.ts";

const mensagemHttp = (status: number) => status === 404 ? "não encontrado (ou o token não enxerga)" : status === 401 ? "token recusado" : status === 403 ? "sem permissão" : `HTTP ${status}`;

export async function getJson(url: string, headers: Record<string, string>, timeoutMs = 20_000): Promise<{ corpo: any; h: Headers }> {
  let res: Response;
  try { res = await fetch(url, { headers: { Accept: "application/json", ...headers }, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e: any) { throw new ErroProvedor(0, `sem resposta de ${new URL(url).host}: ${e?.name === "TimeoutError" ? "tempo esgotado" : e?.message ?? e}`); }
  if (!res.ok) {
    const txt = (await res.text().catch(() => "")).slice(0, 200);
    const msg = mensagemHttp(res.status);
    throw new ErroProvedor(res.status, `${msg}${txt && res.status >= 500 ? `: ${txt}` : ""}`);
  }
  return { corpo: await res.json(), h: res.headers };
}

/** GET de texto (log de job), cortado no fim: guarda só os últimos `maxBytes`. */
export async function getTextoFim(url: string, headers: Record<string, string>, maxBytes: number, timeoutMs = 30_000): Promise<string> {
  let res: Response;
  try { res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e: any) { throw new ErroProvedor(0, `sem resposta de ${new URL(url).host}: ${e?.message ?? e}`); }
  if (!res.ok) throw new ErroProvedor(res.status, mensagemHttp(res.status));
  // Lê em pedaços e mantém só a cauda: log de job pode ter dezenas de MB.
  const leitor = res.body?.getReader();
  if (!leitor) return "";
  const dec = new TextDecoder();
  let cauda = "";
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    cauda += dec.decode(value, { stream: true });
    if (cauda.length > maxBytes * 2) cauda = cauda.slice(-maxBytes);
  }
  cauda += dec.decode();
  return cauda.length > maxBytes ? cauda.slice(-maxBytes) : cauda;
}

/** Pedido com corpo JSON (escrita). Só as ações aprovadas no portão chegam aqui. */
export async function enviarJson(metodo: "POST" | "PUT", url: string, headers: Record<string, string>, corpo: unknown, timeoutMs = 30_000): Promise<any> {
  let res: Response;
  try { res = await fetch(url, { method: metodo, headers: { Accept: "application/json", "Content-Type": "application/json", ...headers }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e: any) { throw new ErroProvedor(0, `sem resposta de ${new URL(url).host}: ${e?.message ?? e}`); }
  const t = await res.text();
  if (!res.ok) throw new ErroProvedor(res.status, `${metodo} ${new URL(url).pathname}: ${mensagemHttp(res.status)} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

/** GET de texto inteiro (arquivo de repositório); null quando não existe. */
export async function getTexto(url: string, headers: Record<string, string>, timeoutMs = 30_000): Promise<string | null> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) }).catch((e) => { throw new ErroProvedor(0, `sem resposta: ${e?.message ?? e}`); });
  if (res.status === 404) return null;
  if (!res.ok) throw new ErroProvedor(res.status, mensagemHttp(res.status));
  return res.text();
}
