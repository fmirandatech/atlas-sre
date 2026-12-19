import { test } from "node:test";
import assert from "node:assert/strict";
import { rotasRepo, type DepsRepo } from "../src/core/repo/rotas.ts";
import { provedorDaUrl } from "../src/core/repo/provedor.ts";

const AGORA = new Date("2026-12-17T12:00:00Z");
const u = (s: string) => new URL(`http://x${s}`);

function deps(remoto: string | null, respostas: (args: string[]) => any, chamadas: string[][] = []): DepsRepo {
  return {
    pasta: () => "/tmp/pacote", remoto: () => (remoto ? provedorDaUrl(remoto) : null), env: () => ({ PATH: "/bin" }), ramoPadrao: () => "main", agora: () => AGORA,
    rodar: async (_p, args) => { chamadas.push(args); const r = respostas(args); if (r instanceof Error) throw r; return r; },
  };
}

test("sem remoto reconhecido: sem repositório, sem chamar o CLI", async () => {
  const ch: string[][] = [];
  const r = await rotasRepo(deps(null, () => [], ch))["GET /repo/prs"](u("/repo/prs?de=revisar"), null, {});
  assert.equal((r.corpo as any).erro, "sem repositório");
  assert.equal(ch.length, 0);
});

test("GitHub revisar: review-requested:@me, normalizado e em cache por 60 s", async () => {
  const ch: string[][] = [];
  const rotas = rotasRepo(deps("https://github.com/acme/loja.git", () => [{ number: 1, title: "t", author: { login: "ana" }, url: "u", createdAt: "2026-12-16T12:00:00Z", isDraft: false, reviewRequests: [], statusCheckRollup: [] }], ch));
  const r = await rotas["GET /repo/prs"](u("/repo/prs?de=revisar"), null, {});
  assert.equal(r.status, 200);
  assert.deepEqual((r.corpo as any).itens.map((i: any) => [i.numero, i.idade_dias]), [[1, 1]]);
  assert.equal((r.corpo as any).provedor, "github");
  assert.ok(ch[0].includes("review-requested:@me"));
  await rotas["GET /repo/prs"](u("/repo/prs?de=revisar"), null, {});
  assert.equal(ch.length, 1, "a segunda leitura vem do cache");
  await rotas["GET /repo/prs"](u("/repo/prs?de=meus"), null, {});
  assert.ok(ch[1].includes("@me") && ch[1].includes("--author"));
});

test("parados: só os prontos com 2 dias ou mais", async () => {
  const pr = (n: number, criado: string, isDraft = false) => ({ number: n, title: "t", author: { login: "a" }, url: "u", createdAt: criado, isDraft, reviewRequests: [], statusCheckRollup: [] });
  const rotas = rotasRepo(deps("https://github.com/acme/loja", () => [pr(1, "2026-12-16T12:00:00Z"), pr(2, "2026-12-14T12:00:00Z"), pr(3, "2026-12-01T12:00:00Z", true)]));
  const r = await rotas["GET /repo/prs"](u("/repo/prs?de=parados"), null, {});
  assert.deepEqual((r.corpo as any).itens.map((i: any) => i.numero), [2]);
});

test("GitLab meus: o --author usa o usuário do glab, não @me", async () => {
  const ch: string[][] = [];
  const rotas = rotasRepo(deps("git@gitlab.com:g/app.git", (a) => (a[0] === "api" ? { username: "caio" } : []), ch));
  await rotas["GET /repo/prs"](u("/repo/prs?de=meus"), null, {});
  assert.deepEqual(ch[0], ["api", "user"]);
  assert.ok(ch[1].includes("--author=caio"));
});

test("sem login: 200 com erro e como, sem cache", async () => {
  let n = 0;
  const rotas = rotasRepo(deps("https://github.com/acme/loja", () => { n++; return Object.assign(new Error("x"), { stderr: "To get started with GitHub CLI, please run:  gh auth login" }); }));
  const r = await rotas["GET /repo/ci"](u("/repo/ci"), null, {});
  assert.equal(r.status, 200);
  assert.equal((r.corpo as any).erro, "sem login");
  assert.match((r.corpo as any).como, /gh auth login/);
  await rotas["GET /repo/ci"](u("/repo/ci"), null, {});
  assert.equal(n, 2, "erro não fica em cache");
});

test("issues: milestone atual entra no filtro e o total do marco vem junto", async () => {
  const ch: string[][] = [];
  const rotas = rotasRepo(deps("https://github.com/acme/loja", (a) => a[0] === "api" ? [{ title: "Sprint 12", due_on: "2026-12-20T00:00:00Z" }]
    : a.includes("@me") ? [{ number: 3, title: "x", url: "u", assignees: [], milestone: { title: "Sprint 12" }, createdAt: "2026-12-10T12:00:00Z", labels: [] }] : [{ number: 3 }, { number: 4 }], ch));
  const r = (await rotas["GET /repo/issues"](u("/repo/issues?sprint=atual"), null, {})).corpo as any;
  assert.equal(r.marco, "Sprint 12");
  assert.equal(r.itens.length, 1);
  assert.equal(r.total_abertas_no_marco, 2);
  assert.ok(ch[1].includes("--milestone") && ch[1].includes("Sprint 12"));
});

test("ci: GitLab usa o ramo padrão", async () => {
  const ch: string[][] = [];
  const rotas = rotasRepo(deps("https://gitlab.com/g/app", () => [{ id: 1, status: "success", ref: "main", sha: "abc", web_url: "w", created_at: "2026-12-17T10:00:00Z", updated_at: "2026-12-17T10:01:00Z" }], ch));
  const r = (await rotas["GET /repo/ci"](u("/repo/ci"), null, {})).corpo as any;
  assert.equal(r.ramo, "main");
  assert.equal(r.execucoes[0].estado, "ok");
  assert.ok(ch[0].includes("--ref") && ch[0].includes("main"));
});

test("ci: sem origin/HEAD local, o ramo padrão vem do provedor", async () => {
  const ch: string[][] = [];
  const d = deps("https://github.com/acme/loja", (a) => a[0] === "repo" ? { defaultBranchRef: { name: "trunk" } } : [], ch);
  d.ramoPadrao = () => null;
  const r = (await rotasRepo(d)["GET /repo/ci"](u("/repo/ci"), null, {})).corpo as any;
  assert.equal(r.ramo, "trunk");
  assert.ok(ch[1].includes("--branch") && ch[1].includes("trunk"));
  const ch2: string[][] = [];
  const d2 = deps("https://gitlab.com/g/app", (a) => a[0] === "api" ? { default_branch: "develop" } : [], ch2);
  d2.ramoPadrao = () => null;
  assert.equal(((await rotasRepo(d2)["GET /repo/ci"](u("/repo/ci"), null, {})).corpo as any).ramo, "develop");
  assert.deepEqual(ch2[0], ["api", "projects/:fullpath"]);
});
