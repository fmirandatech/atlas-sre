import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lerMapaBriefing, lerMapaFrentes } from "../src/core/briefing/mapa.ts";
import { collectJira } from "../src/core/briefing/jira.ts";
import { collectGitlab, todoAindaAcionavel } from "../src/core/briefing/gitlab.ts";
import { jiraApi } from "../src/core/chamados/jira-api.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { pastaComMapa } from "./fixtures/mapa-chamados.ts";
import { credencial, comApi, jiraFalso } from "./fixtures/jira-falso.ts";
import { pastaComBriefing } from "./fixtures/mapa-briefing.ts";

const issue = (k: string, upd = "2026-12-10T10:00:00.000-0300") => ({ key: k, fields: { summary: `S ${k}`, status: { name: "Aberto", statusCategory: { name: "Itens Pendentes" } }, updated: upd, labels: [] } });

test("mapa: arquivos de contexto fora da pasta são recusados; frentes lidas", () => {
  const p = pastaComBriefing();
  assert.equal(lerMapaBriefing(p)!.jira.maximo, 3);
  assert.equal(lerMapaFrentes(p)!.cobranca_dias, 3);
  const y = join(p, ".atlas", "pacote.yaml");
  writeFileSync(y, readFileSync(y, "utf8").replace("contexto: .atlas/briefing/contexto.md", "contexto: ../../etc/passwd"));
  assert.throws(() => lerMapaBriefing(p), /briefing.contexto/);
});

test("Jira: as duas buscas, teto, paginação que não anda, menção ao operador vira 'mentioned'", async () => {
  let paginas = 0;
  const j = await jiraFalso((r) => {
    if (r.url.startsWith("/rest/api/3/myself")) return { status: 200, corpo: { accountId: "id-ana" } };
    if (r.url.startsWith("/rest/api/3/search/jql")) {
      const jql = new URL("http://x" + r.url).searchParams.get("jql");
      if (jql === "assignee = currentUser()") return { status: 200, corpo: { issues: [issue("P-1"), issue("P-2")], isLast: true } };
      paginas++; return { status: 200, corpo: { issues: [issue("P-1"), issue(`P-${10 + paginas}`)], isLast: false, nextPageToken: "mesmo" } };
    }
    if (r.url.startsWith("/rest/api/3/issue/P-11/comment")) return { status: 200, corpo: { comments: [{ id: "9", created: "2026-12-11T10:00:00.000-0300", author: { displayName: "Rui" },
      body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id: "id-ana", text: "@Ana" } }, { type: "text", text: " pode ver?" }] }] } }] } };
    if (r.url.includes("/comment")) return { status: 200, corpo: { comments: [] } };
    return { status: 404, corpo: {} };
  });
  try {
    const mapaCh = lerMapaChamados(pastaComMapa(comApi(j.base, credencial())))!;
    const r = await collectJira({ api: jiraApi(mapaCh), mapa: lerMapaBriefing(pastaComBriefing())!, url: (k) => `${j.base}/browse/${k}` }, null);
    assert.equal(r.ok, true);
    assert.deepEqual(r.issues.map((i) => `${i.key}:${i.origem}`), ["P-1:assigned", "P-2:assigned", "P-11:mentioned"]);
    assert.ok(paginas <= 2, `paginou ${paginas} vezes`);
    assert.equal(r.issues[2].last_comment?.author, "Rui");
  } finally { j.s.close(); }
});

test("GitLab: MRs pelos três papéis, to-do obsoleto descartado, notas e aprovação inferida", async () => {
  const s = createServer((req, res) => {
    const u = req.url!; const j = (c: unknown) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(c));
    if (req.headers["private-token"] !== "tok") return res.writeHead(401).end();
    if (u.startsWith("/user")) return j({ id: 7 });
    if (u.startsWith("/todos")) return j([{ id: 1, target: { title: "MR velho", state: "merged" }, state: "pending" }, { id: 2, target: { title: "MR aberto", state: "opened" }, state: "pending", target_url: "u" }]);
    if (u.includes("scope=assigned_to_me")) return j([{ project_id: 3, iid: 4, title: "A", state: "opened", web_url: "http://g/x/-/merge_requests/4", updated_at: "2026-12-10" }]);
    if (u.includes("reviewer_id=7")) return j([{ project_id: 3, iid: 4, title: "A", state: "opened", web_url: "http://g/x/-/merge_requests/4", updated_at: "2026-12-10" }]);
    if (u.includes("author_id=7")) return j([]);
    if (u.startsWith("/projects/3/merge_requests/4/notes")) return j([{ id: 1, system: true, body: "approved this merge request" }, { id: 2, system: false, body: "ok", author: { name: "Rui" } }]);
    j([]);
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  try {
    const r = await collectGitlab({ provedor: { id: "gl", tipo: "gitlab", nome: "GL", api: `http://127.0.0.1:${(s.address() as any).port}`, web: "x", token: () => "tok" }, maxDetalhe: 10 }, null);
    assert.equal(r.ok, true);
    assert.equal(r.todosObsoletos, 1);
    const mr = r.items.find((i) => i.kind === "mr")!;
    assert.equal(mr.papel, "assignee+reviewer");
    assert.equal(mr.approved, true);
    assert.equal(mr.last_note?.author, "Rui");
  } finally { s.close(); }
});

test("to-dos (porte do legado): só o alvo aberto ou sem estado é acionável", () => {
  const t = (target_state: string | null) => ({ kind: "todo", ext_id: "1", target_state } as any);
  assert.deepEqual(["merged", "closed", "opened", null].map((x) => todoAindaAcionavel(t(x))), [false, false, true, true]);
});
