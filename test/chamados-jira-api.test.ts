import { test } from "node:test";
import assert from "node:assert/strict";
import { jiraApi } from "../src/core/chamados/jira-api.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { pastaComMapa } from "./fixtures/mapa-chamados.ts";
import { credencial, comApi, jiraFalso } from "./fixtures/jira-falso.ts";

test("api: mesmo host da url dos chamados, fora de ~/.config/atlas", () => {
  const arq = credencial();
  assert.equal(lerMapaChamados(pastaComMapa(comApi("http://127.0.0.1:9", arq)))!.api!.base, "http://127.0.0.1:9");
  assert.throws(() => lerMapaChamados(pastaComMapa(comApi("http://127.0.0.1:9", arq).replace(`base: "http://127.0.0.1:9"`, `base: "https://outro.exemplo"`))), /mesmo endereço/);
  assert.throws(() => lerMapaChamados(pastaComMapa(comApi("http://127.0.0.1:9", `${process.env.HOME}/.config/atlas/x.env`))), /credencial/);
});

test("jiraApi: autentica, GET 404 dá null, erro diz método, caminho e status sem a credencial", async () => {
  const j = await jiraFalso((p) => p.url.startsWith("/rest/api/3/myself") ? { status: 200, corpo: { accountId: "a" } }
    : p.url.startsWith("/sumiu") ? { status: 404, corpo: {} } : { status: 400, corpo: { errorMessages: ["ruim"] } });
  try {
    const api = jiraApi(lerMapaChamados(pastaComMapa(comApi(j.base, credencial())))!);
    assert.deepEqual(await api("GET", "/rest/api/3/myself"), { accountId: "a" });
    assert.equal(j.pedidos[0].auth, "Basic " + Buffer.from("ana@exemplo:tok-123").toString("base64"));
    assert.equal(await api("GET", "/sumiu"), null);
    await assert.rejects(api("POST", "/rest/api/2/issue/X-1/transitions?y=1", {}), (e: any) => /POST \/rest\/api\/2\/issue\/X-1\/transitions: HTTP 400/.test(e.message) && !e.message.includes("tok-123"));
  } finally { j.s.close(); }
});

test("comentar.http sem credencial própria usa a da api", () => {
  const arq = credencial();
  const yaml = comApi("http://127.0.0.1:9", arq).replace(/  comentar: \{[^\n]*\n/, `  comentar:\n    http: { url: "http://127.0.0.1:9/rest/api/3/issue/{chave}/comment", formato: adf }\n    id: id\n`);
  assert.equal(lerMapaChamados(pastaComMapa(yaml))!.comentar.http!.credencial.arquivo, arq);
});
