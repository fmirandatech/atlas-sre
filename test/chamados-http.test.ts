import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adfDoTexto, postarComentario } from "../src/core/chamados/comentar.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { MAPA_YAML, pastaComMapa } from "./fixtures/mapa-chamados.ts";

test("adfDoTexto: um parágrafo por linha e menção resolvida como nó (porte do legado)", () => {
  const adf = adfDoTexto("Preciso de @Rui Cliente: qual serviço?\n\nFico no aguardo.", new Map([["Rui Cliente", "id-rui"]]));
  assert.equal(adf.content.length, 2);
  assert.deepEqual(adf.content[0].content, [
    { type: "text", text: "Preciso de " }, { type: "mention", attrs: { id: "id-rui", text: "@Rui Cliente" } }, { type: "text", text: ": qual serviço?" },
  ]);
  assert.deepEqual(adfDoTexto("Oi @Ninguém", new Map()).content[0].content, [{ type: "text", text: "Oi @Ninguém" }]);
});

const credencial = () => {
  const d = mkdtempSync(join(tmpdir(), "cred-"));
  writeFileSync(join(d, "jira.env"), "JIRA_USERNAME=ana@exemplo\nJIRA_API_TOKEN=tok-123\n", { mode: 0o600 });
  return join(d, "jira.env");
};
const comHttp = (porta: number, arq: string, url = `http://127.0.0.1:${porta}`) => MAPA_YAML
  .replace("url: https://chamados.exemplo/browse/{chave}", `url: ${url}/browse/{chave}`)
  .replace('url_comentario: "https://chamados.exemplo/browse/{chave}?focusedCommentId={id}"', `url_comentario: "${url}/browse/{chave}?focusedCommentId={id}"`)
  .replace(/  comentar: \{[^\n]*\n/, `  comentar:\n    http: { url: "${url}/rest/api/3/issue/{chave}/comment", credencial: { arquivo: ${arq}, usuario: JIRA_USERNAME, token: JIRA_API_TOKEN }, formato: adf }\n    id: id\n`);

test("mapa: comentar por HTTP só no mesmo endereço dos chamados e nunca com os segredos do Atlas", () => {
  const arq = credencial();
  assert.equal(lerMapaChamados(pastaComMapa(comHttp(9, arq)))!.comentar.http!.formato, "adf");
  assert.throws(() => lerMapaChamados(pastaComMapa(comHttp(9, arq).replace(`"http://127.0.0.1:9/rest`, `"https://outro.exemplo/rest`))), /mesmo endereço/);
  assert.throws(() => lerMapaChamados(pastaComMapa(comHttp(9, `${process.env.HOME}/.config/atlas/secrets-x.env`))), /credencial/);
});

async function servidor(status: number, resposta: unknown) {
  const pedidos: any[] = [];
  const s = createServer((req, res) => {
    let corpo = ""; req.on("data", (d) => (corpo += d)).on("end", () => {
      pedidos.push({ url: req.url, metodo: req.method, auth: req.headers.authorization, corpo: JSON.parse(corpo || "null") });
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(resposta));
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return { s, porta: (s.address() as any).port as number, pedidos };
}
const FALSO = join(import.meta.dirname, "fixtures", "mcp-chamados-falso.ts");
async function montar(status: number, resposta: unknown) {
  const srv = await servidor(status, resposta);
  const pasta = pastaComMapa(comHttp(srv.porta, credencial()));
  writeFileSync(join(pasta, ".mcp.json"), JSON.stringify({ mcpServers: { falso: { command: process.execPath, args: [FALSO] } } }));
  const { IntegracoesDoNucleo } = await import("../src/core/integracoes-nucleo.ts");
  const integ = new IntegracoesDoNucleo(pasta);
  const sqls: string[] = [];
  const q = async (sql: string) => { sqls.push(sql.trim().split(/\s/)[0]); return /^(INSERT|UPDATE)/.test(sql.trim()) ? [{ id: 1, criado_em: "x" }] : []; };
  return { srv, integ, sqls, deps: { mapa: lerMapaChamados(pasta)!, chamar: integ.chamar.bind(integ), q } };
}

test("posta pela API: ADF com menção, autenticação do arquivo do pacote e id da resposta", async () => {
  const m = await montar(201, { id: "10500" });
  try {
    const r = await postarComentario(m.deps as any, "PROJ-1", "Oi @Rui Cliente, segue o teste.\nObrigada.", 21);
    assert.equal(m.srv.pedidos.length, 1);
    const p = m.srv.pedidos[0];
    assert.equal(p.metodo, "POST");
    assert.equal(p.url, "/rest/api/3/issue/PROJ-1/comment");
    assert.equal(p.auth, "Basic " + Buffer.from("ana@exemplo:tok-123").toString("base64"));
    assert.equal(p.corpo.body.type, "doc");
    assert.deepEqual(p.corpo.body.content[0].content[1], { type: "mention", attrs: { id: "id-rui", text: "@Rui Cliente" } });
    assert.equal(r.comentario_id, "10500");
    assert.match(r.url, /PROJ-1\?focusedCommentId=10500$/);
  } finally { m.srv.s.close(); await m.integ.fechar(); }
});

test("API recusou: erro claro e a reserva da missão é desfeita", async () => {
  const m = await montar(400, { errorMessages: ["campo inválido"] });
  try {
    await assert.rejects(postarComentario(m.deps as any, "PROJ-1", "comentário que vai falhar", 22), /recusou.*400/);
    assert.ok(m.sqls.includes("DELETE"));
  } finally { m.srv.s.close(); await m.integ.fechar(); }
});
