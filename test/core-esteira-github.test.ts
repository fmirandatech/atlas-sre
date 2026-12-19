/** Esteira, fase 4: GitHub Actions no formato do núcleo, log do Actions e a ação de MR proposto. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { pipelineDoGithub, jobDoGithub, projetoDoGithub, proximaPagina, repoDoGithub } from "../src/core/esteira/provedores/github.ts";
import { limparLog, linhaDeErro } from "../src/core/esteira/assinatura.ts";
import { triar } from "../src/core/esteira/triagem.ts";
import { caminhoSeguro, contarDiff, branchDaMissao, temSegredoLiteral } from "../src/core/esteira/acoes.ts";

test("run do Actions: conclusão vira status, ator vira quem disparou", () => {
  const r = pipelineDoGithub({ id: 5, head_branch: "main", head_sha: "abc", html_url: "u", status: "completed", conclusion: "failure", event: "push", updated_at: "2026-11-18T10:00:00Z", triggering_actor: { login: "dev2" }, actor: { login: "outro" } });
  assert.equal(r.status, "falhou"); assert.equal(r.disparado_por, "dev2"); assert.equal(r.ref, "main");
  assert.equal(pipelineDoGithub({ id: 6, status: "in_progress", updated_at: "x" }).status, "outro");
  assert.equal(pipelineDoGithub({ id: 7, status: "completed", conclusion: "success", updated_at: "x" }).status, "sucesso");
  const j = jobDoGithub({ id: 9, name: "build", conclusion: "timed_out", runner_name: "gha-1", html_url: "j" }, r);
  assert.equal(j.failure_reason, "job_execution_timeout"); assert.equal(j.disparado_por, "dev2"); assert.equal(j.runner, "gha-1");
  assert.equal(triar({ failure_reason: j.failure_reason }).classe, "infra");
  assert.equal(projetoDoGithub({ full_name: "org/r", html_url: "h", pushed_at: "p" }).id, "org/r");
  assert.equal(repoDoGithub({ id: 1, full_name: "org/r" }).externo_id, "org/r");
});

test("paginação pelo Link", () => {
  assert.equal(proximaPagina('<https://api.github.com/x?page=2>; rel="next", <https://api.github.com/x?page=5>; rel="last"'), "https://api.github.com/x?page=2");
  assert.equal(proximaPagina('<https://api.github.com/x?page=1>; rel="prev"'), null);
  assert.equal(proximaPagina(null), null);
});

test("log do Actions: carimbo, ##[error] e o fim do job", () => {
  const log = [
    "2026-11-18T10:00:00.1234567Z ##[group]Run npm ci",
    "2026-11-18T10:00:01.0000000Z npm ci",
    "2026-11-18T10:00:02.0000000Z npm ERR! code E401",
    "2026-11-18T10:00:02.5000000Z npm ERR! Unable to authenticate, need: Basic realm=\"nexus\"",
    "2026-11-18T10:00:03.0000000Z ##[error]Process completed with exit code 1.",
    "2026-11-18T10:00:04.0000000Z Post job cleanup.",
  ].join("\n");
  const l = limparLog(log);
  assert.equal(l[0].texto, "Run npm ci");
  assert.equal(l[4].erro, true);
  assert.equal(linhaDeErro(l), 'npm ERR! Unable to authenticate, need: Basic realm="nexus"');
});

test("MR proposto: caminho seguro, diff e branch da missão", () => {
  for (const c of ["roles/docker/tasks/main.yml", "inventario/prd.ini"]) assert.ok(caminhoSeguro(c), c);
  for (const c of ["../etc/passwd", "/etc/x", "a//b", ".git/config", "a/./b", ""]) assert.ok(!caminhoSeguro(c), c);
  assert.deepEqual(contarDiff("a\nb\nc", "a\nB\nc\nd"), { mais: 2, menos: 1 });
  assert.deepEqual(contarDiff(null, "x\ny"), { mais: 2, menos: 0 });
  assert.equal(branchDaMissao(42, "Prune do build cache nos runners ADM"), "atlas/missao-42-prune-do-build-cache-nos-runners-adm");
  assert.equal(branchDaMissao(null, "Ação: só ç!"), "atlas/missao-manual-acao-so-c");
});

test("segredo literal recusa senha em texto, aceita variável e Vault", () => {
  assert.ok(temSegredoLiteral("db:\n  password: hunter22"));
  assert.ok(temSegredoLiteral("token = glpat-" + "AbCdEfGhIjKlMnOp12"));
  assert.ok(!(temSegredoLiteral("password: \"{{ vault_db_password }}\"")));
  assert.ok(!temSegredoLiteral("token: ${GITLAB_TOKEN}"));
  assert.ok(!temSegredoLiteral("senha: !vault |\n  $ANSIBLE_VAULT;1.1;AES256"));
  assert.ok(!temSegredoLiteral("image: harbor/x:1.2\nreplicas: 2"));
});
