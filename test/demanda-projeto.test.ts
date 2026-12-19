import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerMapaDemanda } from "../src/core/demanda/mapa.ts";
import { acaoCriarProjeto } from "../src/core/demanda/projeto.ts";

const YAML = `nome: Teste
demanda:
  projeto:
    provedor: gitlab-falso
    nome: "^[a-z0-9][a-z0-9-]{2,79}$"
    visibilidade: internal
    ramo_padrao: develop
    ramos_extras: [main]
    arquivos: [.gitlab-ci.yml, Dockerfile, nao-existe.txt]
    substituicoes: [{ arquivo: Dockerfile, regex: "^(ARG PROJECT_NAME=).*$", valor: "$1{projeto}" }]
    variaveis: { projeto: "^[A-Za-z][A-Za-z0-9.]{1,100}$" }
    readme: "# {repo}\\n\\nProjeto {projeto}.{chamado}"
    mensagem_commit: "[ci skip] estrutura inicial (missão {missao})"
    copiar_protecoes: true
`;
const pasta = (y = YAML) => { const p = mkdtempSync(join(tmpdir(), "demanda-")); mkdirSync(join(p, ".atlas")); writeFileSync(join(p, ".atlas", "pacote.yaml"), y); return p; };

async function gitlabFalso(o: { existe?: boolean; travado?: boolean } = {}) {
  const pedidos: any[] = [];
  const s = createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
      const u = decodeURIComponent(req.url!); pedidos.push({ m: req.method, u, corpo: b ? JSON.parse(b) : null, tok: req.headers["private-token"] });
      const j = (st: number, c: unknown) => res.writeHead(st, { "content-type": "application/json" }).end(JSON.stringify(c));
      if (req.method === "GET" && u.startsWith("/groups/time/squad")) return j(200, { id: 5, full_path: "time/squad", project_creation_level: o.travado ? "noone" : "developer" });
      if (req.method === "GET" && u.startsWith("/projects/time/squad/app-novo")) return o.existe ? j(200, { id: 9, web_url: "http://x/app-novo" }) : j(404, {});
      if (req.method === "GET" && u.startsWith("/projects/time/squad/app-ref")) return j(200, { id: 7, path: "app-ref", default_branch: "develop" });
      if (req.method === "GET" && u.startsWith("/projects/7/repository/files/.gitlab-ci.yml/raw")) return res.writeHead(200).end("stages: [build]\n");
      if (req.method === "GET" && u.startsWith("/projects/7/repository/files/Dockerfile/raw")) return res.writeHead(200).end("FROM x\nARG PROJECT_NAME=Velho.Nome\nARG PROJECT_NAME=fica\n");
      if (req.method === "GET" && u.startsWith("/projects/7/repository/files/")) return j(404, {});
      if (req.method === "GET" && u.startsWith("/projects/7/protected_branches")) return j(200, [{ name: "main", push_access_levels: [{ access_level: 0 }], merge_access_levels: [{ access_level: 40 }] }]);
      if (req.method === "POST" && u === "/projects") return j(201, { id: 99, web_url: "http://x/time/squad/app-novo" });
      if (req.method === "POST" || req.method === "PUT") return j(201, {});
      j(404, {});
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  return { s, pedidos, def: { id: "gitlab-falso", tipo: "gitlab" as const, nome: "Falso", api: `http://127.0.0.1:${(s.address() as any).port}`, web: "http://x", token: () => "tok-gl" } };
}

const ctx = { missaoId: 3, contextoTipo: null, contextoRef: null };
const montar = (def: any, p = pasta(), dono = async () => "") => acaoCriarProjeto(async () => ({ mapa: lerMapaDemanda(p)!, provedor: def, conferirDono: dono }));
const ENTRADA = { grupo: "time/squad", nome: "app-novo", referencia: "time/squad/app-ref", variaveis: { projeto: "Time.App.Novo" } };

test("mapa: sem bloco null; regex inválido lança", () => {
  const p = mkdtempSync(join(tmpdir(), "demanda-")); mkdirSync(join(p, ".atlas")); writeFileSync(join(p, ".atlas", "pacote.yaml"), "nome: X\n");
  assert.equal(lerMapaDemanda(p), null);
  assert.throws(() => lerMapaDemanda(pasta(YAML.replace('nome: "^[a-z0-9][a-z0-9-]{2,79}$"', 'nome: "("'))), /demanda.projeto.nome/);
});

test("planejar: arquivos da referência com a substituição só na primeira, README do modelo, proteções; nada escrito", async () => {
  const g = await gitlabFalso();
  try {
    const plano = await montar(g.def).planejar(ENTRADA, ctx);
    const d: any = plano.dados;
    assert.deepEqual(d.arquivos.map((a: any) => a.caminho), [".gitlab-ci.yml", "Dockerfile", "README.md"]);
    assert.equal(d.arquivos[1].conteudo, "FROM x\nARG PROJECT_NAME=Time.App.Novo\nARG PROJECT_NAME=fica\n");
    assert.equal(d.arquivos[2].conteudo, "# app-novo\n\nProjeto Time.App.Novo.");
    assert.match(plano.chamadas.join("\n"), /protected_branches \{name: main/);
    assert.ok(!plano.chamadas.join("").includes("tok-gl"));
    assert.equal(g.pedidos.filter((x) => x.m !== "GET").length, 0);
    assert.equal(g.pedidos[0].tok, "tok-gl");
  } finally { g.s.close(); }
});

test("recusas: nome fora do regex, variável faltando ou estranha, grupo travado, projeto que já existe, chamado de outro", async () => {
  const g = await gitlabFalso();
  try {
    const a = montar(g.def);
    await assert.rejects(a.planejar({ ...ENTRADA, nome: "App Novo" }, ctx), /nome/);
    await assert.rejects(a.planejar({ ...ENTRADA, variaveis: {} }, ctx), /projeto/);
    await assert.rejects(a.planejar({ ...ENTRADA, variaveis: { projeto: "X.Y", extra: "z" } }, ctx), /extra/);
    await assert.rejects(a.planejar({ ...ENTRADA, variaveis: { projeto: "../x" } }, ctx), /projeto/);
    await assert.rejects(montar(g.def, pasta(), async () => { throw new Error("o PROJ-1 não está em seu nome"); }).planejar(ENTRADA, { ...ctx, contextoTipo: "chamado", contextoRef: "PROJ-1" }), /seu nome/);
  } finally { g.s.close(); }
  const t = await gitlabFalso({ travado: true });
  try { await assert.rejects(montar(t.def).planejar(ENTRADA, ctx), /travada/); } finally { t.s.close(); }
  const e = await gitlabFalso({ existe: true });
  try { assert.match((await montar(e.def).planejar(ENTRADA, ctx)).jaFeito ?? "", /já existe/); } finally { e.s.close(); }
});

test("executar: projeto, commit no ramo padrão, ramo extra e proteções, nessa ordem", async () => {
  const g = await gitlabFalso();
  try {
    const a = montar(g.def);
    const r = await a.executar(await a.planejar(ENTRADA, ctx), ctx);
    assert.equal(r.ok, true);
    const esc = g.pedidos.filter((x) => x.m !== "GET").map((x) => `${x.m} ${x.u.split("?")[0]}`);
    assert.deepEqual(esc, ["POST /projects", "POST /projects/99/repository/commits", "PUT /projects/99", "POST /projects/99/repository/branches", "POST /projects/99/protected_branches"]);
    const commit = g.pedidos.find((x) => x.u.startsWith("/projects/99/repository/commits"));
    assert.equal(commit.corpo.branch, "develop");
    assert.equal(commit.corpo.commit_message, "[ci skip] estrutura inicial (missão 3)");
  } finally { g.s.close(); }
});

test("leituras: grupo com os projetos; projeto com as proteções", async () => {
  const { lerProjetoOuGrupo } = await import("../src/core/demanda/projeto.ts");
  const g = await gitlabFalso();
  try {
    const r: any = await lerProjetoOuGrupo(g.def, "time/squad/app-ref");
    assert.equal(r.tipo, "projeto");
    assert.equal(r.protegidas[0].nome, "main");
  } finally { g.s.close(); }
});

// ---- Revisão final do 3B ----
test("card mostra a referência completa e o conteúdo de cada arquivo; $& da variável não expande", async () => {
  const g = await gitlabFalso();
  try {
    const plano = await montar(g.def).planejar({ ...ENTRADA, variaveis: { projeto: "Time.App" } }, ctx);
    assert.match(plano.resumo, /time\/squad\/app-ref/);
    const c = plano.chamadas.join("\n");
    assert.match(c, /ARG PROJECT_NAME=Time\.App/);
    assert.match(c, /PUT \/projects\/:novo \{default_branch: develop\}/);
  } finally { g.s.close(); }
});

test("ramo já protegido pelo GitLab (409): troca pela proteção da referência", async () => {
  const g = await gitlabFalso();
  const orig = g.s.listeners("request")[0] as any;
  let ja = true;
  g.s.removeAllListeners("request");
  g.s.on("request", (req: any, res: any) => {
    if (req.method === "POST" && req.url === "/projects/99/protected_branches" && ja) { ja = false; req.resume(); return res.writeHead(409, { "content-type": "application/json" }).end('{"message":"já protegido"}'); }
    if (req.method === "DELETE") { g.pedidos.push({ m: "DELETE", u: decodeURIComponent(req.url) }); return res.writeHead(204).end(); }
    return orig(req, res);
  });
  try {
    const a = montar(g.def);
    const r = await a.executar(await a.planejar(ENTRADA, ctx), ctx);
    assert.equal(r.ok, true);
    assert.ok(g.pedidos.some((x) => x.m === "DELETE" && x.u === "/projects/99/protected_branches/main"));
  } finally { g.s.close(); }
});
