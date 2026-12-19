import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerMapaVault, vaultExiste, acaoCriarSegredo } from "../src/core/demanda/vault.ts";

async function vaultFalso(existentes: Set<string>, falharEm?: string) {
  const pedidos: any[] = [];
  const s = createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
      const u = req.url!; pedidos.push({ m: req.method, u, corpo: b ? JSON.parse(b) : null, tok: req.headers["x-vault-token"] });
      const j = (st: number, c: unknown) => res.writeHead(st, { "content-type": "application/json" }).end(JSON.stringify(c));
      const m = /^\/v1\/(\w+)\/(metadata|data)\/(.+)$/.exec(u);
      if (!m) return j(404, {});
      const chave = `${m[1]}/${m[3]}`;
      if (req.method === "GET") return existentes.has(chave) ? j(200, m[2] === "data" ? { data: { data: { SENHA_SECRETA: "valor-que-nao-pode-vazar", OUTRA: "x" } } } : { data: {} }) : j(404, {});
      if (falharEm === chave) return j(500, { errors: ["falhou"] });
      existentes.add(chave); return j(200, { data: { version: 1 } });
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return { s, pedidos, url: `http://127.0.0.1:${(s.address() as any).port}` };
}

function pasta(url: string) {
  const d = mkdtempSync(join(tmpdir(), "vault-"));
  writeFileSync(join(d, "segredos.env"), `export VAULT_ADDR=${url}\nexport VAULT_TOKEN="tok-vault-123"\n`, { mode: 0o600 });
  const p = mkdtempSync(join(tmpdir(), "pac-")); mkdirSync(join(p, ".atlas"));
  writeFileSync(join(p, ".atlas", "pacote.yaml"), `nome: T
vault:
  credencial: { arquivo: ${join(d, "segredos.env")}, endereco: VAULT_ADDR, token: VAULT_TOKEN }
  dados: "{ambiente}/data/{dominio}/{app}"
  metadados: "{ambiente}/metadata/{dominio}/{app}"
  ambientes: [dev, hmg, prd]
  variaveis: { dominio: "^[a-z0-9-]{2,40}$", app: "^[a-z0-9][a-z0-9-]{2,79}$" }
  chaves_iniciais: { dev: { AMBIENTE: Development }, hmg: { AMBIENTE: Staging }, prd: { AMBIENTE: Production } }
`);
  return p;
}
const ctx = { missaoId: 1, contextoTipo: null, contextoRef: null };
const sem = async () => "";

test("variável hostil é recusada antes de qualquer chamada", async () => {
  const v = await vaultFalso(new Set());
  try {
    const a = acaoCriarSegredo(async () => ({ mapa: lerMapaVault(pasta(v.url))!, conferirDono: sem }));
    await assert.rejects(a.planejar({ variaveis: { dominio: "../x", app: "app-um" } }, ctx), /dominio/);
    await assert.rejects(a.planejar({ variaveis: { dominio: "dom", app: "App Um" } }, ctx), /app/);
    assert.equal(v.pedidos.length, 0);
  } finally { v.s.close(); }
});

test("vault_existe: só os nomes das chaves, nunca os valores", async () => {
  const v = await vaultFalso(new Set(["dev/dom/app-um"]));
  try {
    const r = await vaultExiste(lerMapaVault(pasta(v.url))!, "dev", { dominio: "dom", app: "app-um" });
    assert.deepEqual(r, { path: "dev/dom/app-um", existe: true, chaves: ["SENHA_SECRETA", "OUTRA"] });
    assert.ok(!JSON.stringify(r).includes("valor-que-nao-pode-vazar"));
    assert.equal(v.pedidos[0].tok, "tok-vault-123");
  } finally { v.s.close(); }
});

test("planejar cria só o que falta; todos existentes dá já feito; executar manda cas 0 e as chaves do ambiente", async () => {
  const ex = new Set(["dev/dom/app-um"]);
  const v = await vaultFalso(ex);
  try {
    const a = acaoCriarSegredo(async () => ({ mapa: lerMapaVault(pasta(v.url))!, conferirDono: sem }));
    const plano = await a.planejar({ variaveis: { dominio: "dom", app: "app-um" } }, ctx);
    assert.match(plano.resumo, /já existem: dev\/dom\/app-um/);
    assert.ok(!JSON.stringify(plano).includes("tok-vault-123"));
    const r = await a.executar(plano, ctx);
    assert.equal(r.ok, true);
    const posts = v.pedidos.filter((x) => x.m === "POST");
    assert.deepEqual(posts.map((x) => x.u), ["/v1/hmg/data/dom/app-um", "/v1/prd/data/dom/app-um"]);
    assert.deepEqual(posts[0].corpo, { data: { AMBIENTE: "Staging" }, options: { cas: 0 } });
    assert.match((await a.planejar({ variaveis: { dominio: "dom", app: "app-um" } }, ctx)).jaFeito ?? "", /já existem/);
  } finally { v.s.close(); }
});

test("erro no meio diz o que foi criado antes, sem o token", async () => {
  const v = await vaultFalso(new Set(), "hmg/dom/app-dois");
  try {
    const a = acaoCriarSegredo(async () => ({ mapa: lerMapaVault(pasta(v.url))!, conferirDono: sem }));
    await assert.rejects(a.executar(await a.planejar({ variaveis: { dominio: "dom", app: "app-dois" } }, ctx), ctx),
      (e: any) => /criados antes: dev\/dom\/app-dois/.test(e.message) && !e.message.includes("tok-vault-123"));
  } finally { v.s.close(); }
});

// ---- Revisão final do 3B ----
test("o núcleo recusa %2e%2e, ? e # mesmo com regex frouxo do pacote; regex sem âncora vira ancorado", async () => {
  const v = await vaultFalso(new Set());
  try {
    const p = pasta(v.url);
    const y = join(p, ".atlas", "pacote.yaml");
    writeFileSync(y, (await import("node:fs")).readFileSync(y, "utf8").replace('dominio: "^[a-z0-9-]{2,40}$"', 'dominio: "[a-z]+"').replace('app: "^[a-z0-9][a-z0-9-]{2,79}$"', 'app: ".+"'));
    const a = acaoCriarSegredo(async () => ({ mapa: lerMapaVault(p)!, conferirDono: sem }));
    for (const app of ["%2e%2e", "a?b", "a#b", "A B"]) await assert.rejects(a.planejar({ variaveis: { dominio: "dom", app } }, ctx), /app/, app);
    await assert.rejects(a.planejar({ variaveis: { dominio: "dom1", app: "app-um" } }, ctx), /dominio/);
    assert.equal(v.pedidos.length, 0);
  } finally { v.s.close(); }
});

test("planejar decide pelo metadata: nenhum GET no path de dados", async () => {
  const v = await vaultFalso(new Set(["dev/dom/app-um"]));
  try {
    const a = acaoCriarSegredo(async () => ({ mapa: lerMapaVault(pasta(v.url))!, conferirDono: sem }));
    await a.planejar({ variaveis: { dominio: "dom", app: "app-um" } }, ctx);
    assert.equal(v.pedidos.filter((x) => x.m === "GET" && x.u.includes("/data/")).length, 0);
  } finally { v.s.close(); }
});

test("mapa do Vault exige KV v2 (/data/ e /metadata/)", () => {
  const v = "http://127.0.0.1:1";
  const p = pasta(v);
  const y = join(p, ".atlas", "pacote.yaml");
  const fs = require("node:fs");
  fs.writeFileSync(y, fs.readFileSync(y, "utf8").replace('dados: "{ambiente}/data/{dominio}/{app}"', 'dados: "{ambiente}/{dominio}/{app}"'));
  assert.throws(() => lerMapaVault(p), /dados/);
});
