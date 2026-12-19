import { test } from "node:test";
import assert from "node:assert/strict";
import {
  provedorDaUrl, ciDoRollup, normalizarPrsGithub, normalizarMrsGitlab, normalizarRunsGithub,
  normalizarPipelinesGitlab, normalizarIssues, milestoneAtual, erroDoCli,
} from "../src/core/repo/provedor.ts";

const AGORA = new Date("2026-12-17T12:00:00Z");

test("provedorDaUrl: GitHub e GitLab por https e ssh; desconhecido é null", () => {
  assert.deepEqual(provedorDaUrl("https://github.com/acme/loja.git"), { provedor: "github", host: "github.com", caminho: "acme/loja", url: "https://github.com/acme/loja" });
  assert.deepEqual(provedorDaUrl("git@github.com:acme/loja.git"), { provedor: "github", host: "github.com", caminho: "acme/loja", url: "https://github.com/acme/loja" });
  assert.equal(provedorDaUrl("https://gitlab.com/grupo/sub/app.git")?.provedor, "gitlab");
  assert.equal(provedorDaUrl("https://gitlab.com/grupo/sub/app.git")?.caminho, "grupo/sub/app");
  assert.equal(provedorDaUrl("ssh://git@gitlab.exemplo.com:2222/time/api.git")?.provedor, "gitlab");
  assert.equal(provedorDaUrl("ssh://git@gitlab.exemplo.com:2222/time/api.git")?.host, "gitlab.exemplo.com");
  assert.equal(provedorDaUrl("https://github.exemplo.com/time/api")?.provedor, "github");
  assert.equal(provedorDaUrl("https://bitbucket.org/a/b.git"), null);
  assert.equal(provedorDaUrl(""), null);
  // credencial embutida na url nunca sai
  assert.equal(provedorDaUrl("https://usuario:segredo@github.com/acme/loja.git")?.url, "https://github.com/acme/loja");
});

test("provedorDaUrl: host extra declarado como GitLab", () => {
  assert.equal(provedorDaUrl("https://git.interno.exemplo/time/api.git", { gitlab: ["git.interno.exemplo"] })?.provedor, "gitlab");
});

test("ciDoRollup: falhou vence rodando, que vence ok; vazio é null", () => {
  assert.equal(ciDoRollup([]), null);
  assert.equal(ciDoRollup(undefined), null);
  assert.equal(ciDoRollup([{ __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" }, { __typename: "CheckRun", status: "COMPLETED", conclusion: "SKIPPED" }]), "ok");
  assert.equal(ciDoRollup([{ __typename: "CheckRun", status: "IN_PROGRESS", conclusion: "" }, { __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" }]), "rodando");
  assert.equal(ciDoRollup([{ __typename: "CheckRun", status: "IN_PROGRESS" }, { __typename: "CheckRun", status: "COMPLETED", conclusion: "FAILURE" }]), "falhou");
  assert.equal(ciDoRollup([{ __typename: "StatusContext", state: "PENDING" }]), "rodando");
  assert.equal(ciDoRollup([{ __typename: "StatusContext", state: "ERROR" }]), "falhou");
  assert.equal(ciDoRollup([{ __typename: "CheckRun", status: "COMPLETED", conclusion: "TIMED_OUT" }]), "falhou");
});

test("normalizarPrsGithub", () => {
  const itens = normalizarPrsGithub([{
    number: 42, title: "Corrige o checkout", author: { login: "ana" }, url: "https://github.com/acme/loja/pull/42",
    createdAt: "2026-12-14T12:00:00Z", isDraft: true, reviewRequests: [{ __typename: "User", login: "bia" }, { __typename: "Team", name: "plataforma" }],
    statusCheckRollup: [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" }],
  }], AGORA);
  assert.deepEqual(itens, [{ numero: 42, titulo: "Corrige o checkout", autor: "ana", url: "https://github.com/acme/loja/pull/42", idade_dias: 3, ci: "ok", revisores: ["bia", "plataforma"], rascunho: true }]);
});

test("normalizarMrsGitlab: draft, revisores e pipeline do MR quando vier", () => {
  const itens = normalizarMrsGitlab([
    { iid: 7, title: "Draft: nova fila", author: { username: "caio" }, web_url: "https://gitlab.com/g/app/-/merge_requests/7", created_at: "2026-12-16T12:00:00Z", draft: true, reviewers: [{ username: "ana" }], head_pipeline: { status: "failed" } },
    { iid: 8, title: "Sobe versão", author: { username: "dani" }, web_url: "u", created_at: "2026-12-17T11:00:00Z", work_in_progress: false, reviewers: [] },
  ], AGORA);
  assert.deepEqual(itens[0], { numero: 7, titulo: "Draft: nova fila", autor: "caio", url: "https://gitlab.com/g/app/-/merge_requests/7", idade_dias: 1, ci: "falhou", revisores: ["ana"], rascunho: true });
  assert.equal(itens[1].ci, null);
  assert.equal(itens[1].idade_dias, 0);
  assert.equal(itens[1].rascunho, false);
});

test("normalizarRunsGithub e normalizarPipelinesGitlab: estado comum, no máximo 5", () => {
  const runs = Array.from({ length: 7 }, (_, i) => ({ databaseId: i, displayTitle: `run ${i}`, status: i === 0 ? "in_progress" : "completed", conclusion: i === 1 ? "failure" : i === 0 ? "" : "success", createdAt: "2026-12-17T10:00:00Z", updatedAt: "2026-12-17T10:05:00Z", url: `https://x/${i}`, headBranch: "main" }));
  const r = normalizarRunsGithub(runs);
  assert.equal(r.length, 5);
  assert.deepEqual(r.slice(0, 3).map((x) => x.estado), ["rodando", "falhou", "ok"]);
  assert.deepEqual(r[1], { id: 1, titulo: "run 1", estado: "falhou", ramo: "main", url: "https://x/1", em: "2026-12-17T10:00:00Z", duracao_s: 300 });
  const p = normalizarPipelinesGitlab([
    { id: 9, status: "failed", ref: "main", sha: "abcdef1234", web_url: "https://g/9", created_at: "2026-12-17T10:00:00Z", updated_at: "2026-12-17T10:01:00Z" },
    { id: 10, status: "running", ref: "main", sha: "1234567890", web_url: "https://g/10", created_at: "2026-12-17T11:00:00Z", updated_at: "2026-12-17T11:00:00Z" },
    { id: 11, status: "success", ref: "main", sha: "1111111111", web_url: "https://g/11", created_at: "2026-12-17T09:00:00Z", updated_at: "2026-12-17T09:00:30Z" },
    { id: 12, status: "canceled", ref: "main", sha: "2222222222", web_url: "https://g/12", created_at: "2026-12-17T08:00:00Z", updated_at: "2026-12-17T08:00:30Z" },
  ]);
  assert.deepEqual(p.map((x) => x.estado), ["falhou", "rodando", "ok", "cancelado"]);
  assert.equal(p[0].titulo, "pipeline #9 · abcdef12");
  assert.equal(p[0].duracao_s, 60);
});

test("normalizarIssues: GitHub e GitLab", () => {
  assert.deepEqual(normalizarIssues([{ number: 3, title: "Erro no login", url: "https://github.com/a/b/issues/3", assignees: [{ login: "ana" }], milestone: { title: "Sprint 12" }, createdAt: "2026-12-10T12:00:00Z", labels: [{ name: "bug" }] }], AGORA),
    [{ numero: 3, titulo: "Erro no login", url: "https://github.com/a/b/issues/3", responsaveis: ["ana"], marco: "Sprint 12", idade_dias: 7, rotulos: ["bug"] }]);
  assert.deepEqual(normalizarIssues([{ iid: 5, title: "Tela nova", web_url: "https://g/5", assignees: [{ username: "caio" }], milestone: null, created_at: "2026-12-16T12:00:00Z", labels: ["front"] }], AGORA),
    [{ numero: 5, titulo: "Tela nova", url: "https://g/5", responsaveis: ["caio"], marco: null, idade_dias: 1, rotulos: ["front"] }]);
});

test("milestoneAtual: a aberta que vence primeiro a partir de hoje; sem data fica por último; nenhuma é null", () => {
  assert.equal(milestoneAtual([], AGORA), null);
  const l = [
    { title: "Sem data", due_on: null },
    { title: "Sprint 13", due_on: "2026-12-31T00:00:00Z" },
    { title: "Sprint 12", due_on: "2026-12-20T00:00:00Z" },
    { title: "Atrasada", due_on: "2026-12-01T00:00:00Z" },
  ];
  assert.equal(milestoneAtual(l, AGORA), "Sprint 12");
  assert.equal(milestoneAtual([{ title: "Só GitLab", due_date: "2026-12-18" }, { title: "Sem data" }], AGORA), "Só GitLab");
  assert.equal(milestoneAtual([{ title: "Sem data" }], AGORA), "Sem data");
  assert.equal(milestoneAtual([{ title: "Atrasada", due_on: "2026-12-01T00:00:00Z" }], AGORA), "Atrasada");
});

test("erroDoCli: sem login, sem a ferramenta e outro erro", () => {
  assert.deepEqual(erroDoCli("github", { code: "ENOENT" }), { erro: "sem a ferramenta", como: "instale o gh (GitHub CLI) no ambiente do pacote, por exemplo com mise use gh" });
  assert.equal(erroDoCli("github", { stderr: "To get started with GitHub CLI, please run:  gh auth login" }).erro, "sem login");
  assert.match(erroDoCli("github", { stderr: "gh auth login" }).como, /gh auth login/);
  assert.equal(erroDoCli("gitlab", { stderr: "none of the git remotes configured for this repository points to a known GitLab host. Please use `glab auth login`" }).erro, "sem login");
  assert.equal(erroDoCli("gitlab", { stderr: "401 Unauthorized" }).erro, "sem login");
  assert.match(erroDoCli("gitlab", { stderr: "401 Unauthorized" }).como, /glab auth login/);
  assert.equal(erroDoCli("gitlab", { stderr: "boom\nlinha final" }).erro, "linha final");
});
