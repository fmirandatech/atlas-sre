// Jira falso (servidor HTTP local) e mapa de chamados com api, para os testes (dados inventados).
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAPA_YAML } from "./mapa-chamados.ts";

export const credencial = () => {
  const d = mkdtempSync(join(tmpdir(), "cred-"));
  writeFileSync(join(d, "jira.env"), "JIRA_USERNAME=ana@exemplo\nJIRA_API_TOKEN=tok-123\n", { mode: 0o600 });
  return join(d, "jira.env");
};
export const comApi = (base: string, arq: string, extra = "") => MAPA_YAML
  .replace("url: https://chamados.exemplo/browse/{chave}", `url: ${base}/browse/{chave}`)
  .replace('url_comentario: "https://chamados.exemplo/browse/{chave}?focusedCommentId={id}"', `url_comentario: "${base}/browse/{chave}?focusedCommentId={id}"`)
  + `  api: { base: "${base}", credencial: { arquivo: ${arq}, usuario: JIRA_USERNAME, token: JIRA_API_TOKEN } }\n${extra}`;

export async function jiraFalso(rotas: (req: { metodo: string; url: string; corpo: any }) => { status: number; corpo?: unknown }) {
  const pedidos: any[] = [];
  const s = createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
      const p = { metodo: req.method!, url: req.url!, corpo: b ? JSON.parse(b) : null, auth: req.headers.authorization };
      pedidos.push(p);
      const r = rotas(p);
      res.writeHead(r.status, { "content-type": "application/json" }).end(r.corpo === undefined ? "" : JSON.stringify(r.corpo));
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return { s, base: `http://127.0.0.1:${(s.address() as any).port}`, pedidos };
}

