/** Esteira, fase 2: limpeza do log do GitLab 17+, linha do erro, assinatura estável, segredos e triagem. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { limparLog, linhaDeErro, normalizar, mascararSegredos, hashDe, trechoParaGuardar } from "../src/core/esteira/assinatura.ts";
import { triar, REGRAS_GENERICAS } from "../src/core/esteira/triagem.ts";
import { pipelineDoGitlab, jobDoGitlab } from "../src/core/esteira/provedores/gitlab.ts";
import { agruparFalhas, textoParaQuemDisparou } from "../ui/src/esteira-logica.ts";

const T = (s: string, o = "O", mais = false) => `2026-11-18T17:54:46.147309Z 01${o}${mais ? "+" : " "}${s}`;
// Formato real do GitLab 19: carimbo, stream (O/E), "+" continua a linha e o código de cor fica partido.
const LOG = [
  T("\x1b[32;1m$ npm ci\x1b[0;m"),
  T("npm ERR! code ERESOLVE", "E"),
  T("npm ERR! ERESOLVE unable to resolve dependency tree", "E"),
  T("\x1b[0"), T("K\x1b[0", "O", true), T("KCleaning up project directory and file based variables", "O", true),
  T("\x1b[31;1mERROR: Job failed: exit code 1\x1b[0;m"),
].join("\n");

test("limparLog junta as continuações e tira carimbo, cor e stream", () => {
  const l = limparLog(LOG);
  assert.deepEqual(l.map((x) => x.texto), ["$ npm ci", "npm ERR! code ERESOLVE", "npm ERR! ERESOLVE unable to resolve dependency tree", "KCleaning up project directory and file based variables".slice(1), "ERROR: Job failed: exit code 1"].map((s) => s));
  assert.equal(l[1].erro, true);
});

test("linhaDeErro pula o ruído do runner e prefere a linha com erro", () => {
  assert.equal(linhaDeErro(limparLog(LOG)), "npm ERR! ERESOLVE unable to resolve dependency tree");
  // Nada impresso: o último comando vira a pista.
  const mudo = limparLog([T("$ if [ -n \"$SONAR_TOKEN\" ];then # collapsed multi-line command"), T("Cleaning up project directory and file based variables"), T("ERROR: Job failed: exit code 1")].join("\n"));
  assert.match(linhaDeErro(mudo), /^o comando saiu com erro sem mensagem: if \[ -n "\$SONAR_TOKEN" \];then$/);
});

test("normalizar dá a mesma assinatura para execuções diferentes do mesmo erro", () => {
  const a = normalizar("Para o projeto APP-EXEMPLO_RAMO-EXEMPLO-18 não existe a variavel X em /builds/grupo/app-exemplo/app.js:12", { projeto: "app-exemplo" });
  const b = normalizar("Para o projeto APP-EXEMPLO_RAMO-EXEMPLO-19 não existe a variavel X em /builds/grupo/app-exemplo/app.js:40", { projeto: "app-exemplo" });
  assert.equal(a, b);
  assert.equal(normalizar("pull 192.0.2.31:5000/app@sha256:3ad4345ba1dbac7288e86000cc01cd68 at 2026-11-18T16:45:21Z"), "pull <ip>/app@<digest> at <data>");
  assert.equal(normalizar("bash_feature/proj-1611/x_api-pagto: No such file", { ref: "feature/proj-1611/x", projeto: "api-pagto" }), "bash_<ref>_<projeto>: No such file");
  assert.notEqual(hashDe(a), hashDe("outra coisa"));
});

test("segredos não ficam no trecho guardado", () => {
  const s = mascararSegredos("token glpat-" + "AbCdEfGhIjKlMnOp12 e PRIVATE-TOKEN: xyz123 e password=hunter2 e https://user:segredo@git.x/a.git e AKIA" + "ABCDEFGHIJKLMNOP");
  for (const v of ["AbCdEfGhIjKlMnOp12", "xyz123", "hunter2", "segredo", "ABCDEFGHIJKLMNOP"]) assert.ok(!s.includes(v), v);
  const t = trechoParaGuardar([{ texto: "Authorization: Bearer abc.def.ghi", erro: false }]);
  assert.ok(!t.includes("abc.def.ghi"));
  assert.ok(trechoParaGuardar(Array.from({ length: 2000 }, (_, i) => ({ texto: `linha ${i}`, erro: false })), 1000).length <= 1000);
});

test("triagem: motivo do GitLab, regra do pacote antes da genérica, e indefinida sem regra", () => {
  assert.equal(triar({ failure_reason: "runner_system_failure" }).classe, "infra");
  assert.equal(triar({ failure_reason: "script_failure", linha: "write /var/lib/docker/x: no space left on device" }).regra, "disco-cheio");
  assert.equal(triar({ failure_reason: "script_failure", linha: "ERROR: pull access denied for x" }).classe, "infra");
  assert.equal(triar({ failure_reason: "script_failure", linha: "error CS0246: The type or namespace name 'X' could not be found" }).classe, "aplicacao");
  assert.equal(triar({ failure_reason: "script_failure", linha: "npm ERR! code ERESOLVE" }).regra, "node-build");
  assert.equal(triar({ failure_reason: "script_failure", linha: "algo estranho" }).classe, "indefinida");
  const doPacote = [{ id: "kvm", classe: "aplicacao" as const, regex: /não existe a variavel/, dica: "cadastrar no KVM" }];
  assert.equal(triar({ linha: "não existe a variavel X; connection refused" }, doPacote).regra, "kvm");
  assert.equal(triar({ linha: "não existe a variavel X; connection refused" }).regra, "rede");
  assert.ok(REGRAS_GENERICAS.every((r) => r.dica && r.id));
});

test("gitlab: pipeline e job viram o formato do núcleo", () => {
  assert.deepEqual(pipelineDoGitlab({ id: 9, ref: "develop", sha: "a", status: "failed", source: "push", updated_at: "2026-11-18T10:00:00Z", web_url: "u" }),
    { id: "9", ref: "develop", sha: "a", url: "u", status: "falhou", origem: "push", atualizado_em: "2026-11-18T10:00:00Z", criado_em: null });
  const j = jobDoGitlab({ id: 7, name: "build", stage: "build", failure_reason: "script_failure", user: { username: "dev1" }, runner: { description: "runner-exemplo" }, allow_failure: true });
  assert.equal(j.disparado_por, "dev1"); assert.equal(j.runner, "runner-exemplo"); assert.equal(j.permite_falha, true);
});

const F = (x: Partial<any>) => ({ id: 1, projeto_caminho: "g/app", squad: "Pagamentos", squad_id: 1, repositorio_id: null, repo_papel: null, ref: "develop", job_nome: "build", job_url: "https://git/j/1", pipeline_url: null,
  disparado_por: "dev1", linha_erro: "npm ERR! code ERESOLVE", dica: "erro de build ou de dependência no projeto Node", classe: "aplicacao", regra: "node-build", status: "aberta", falhou_em: "2026-11-18T10:00:00Z", vezes: 1, assinatura_hash: "h1", ...x });

test("agrupar: squad com infra primeiro, repetição vira um item", () => {
  const g = agruparFalhas([F({ id: 1 }), F({ id: 2, falhou_em: "2026-11-18T11:00:00Z" }), F({ id: 3, squad: null, squad_id: null, classe: "infra", assinatura_hash: "h2" })]);
  assert.equal(g[0].nome, "Seus repositórios");
  assert.equal(g[1].itens.length, 1);
  assert.equal(g[1].itens[0].id, 2);
});

test("texto para quem disparou: 1ª pessoa, sem travessão, com o link", () => {
  const t = textoParaQuemDisparou(F({}));
  assert.match(t, /^Oi @dev1, o job build do app no ramo develop falhou: npm ERR! code ERESOLVE\./);
  assert.match(t, /Pelo que vi, erro de build/);
  assert.match(t, /Log: https:\/\/git\/j\/1/);
  assert.ok(!/[—–]/.test(t));
});
