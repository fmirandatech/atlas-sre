/** Esteira, fase 1: validação do cadastro, caminho colado como URL, mapa no pedido e leitura dos provedores. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarCaminho, validarSquad, validarOrigem, validarRepositorio, textoDoMapa } from "../src/core/esteira/cadastro.ts";
import { lerTotal, repoDoGitlab } from "../src/core/esteira/provedores/gitlab.ts";
import { repoDoGithub } from "../src/core/esteira/provedores/github.ts";

const provs = [{ id: "gl", tipo: "gitlab" as const }, { id: "gh", tipo: "github" as const }];

test("caminho aceita URL colada, .git e sufixo /-/", () => {
  assert.equal(normalizarCaminho("https://git.exemplo/squad-a/backend/"), "squad-a/backend");
  assert.equal(normalizarCaminho("https://git.exemplo/devops/iac/ansible.git"), "devops/iac/ansible");
  assert.equal(normalizarCaminho("https://git.exemplo/devops/iac/ansible/-/tree/master"), "devops/iac/ansible");
  assert.equal(normalizarCaminho("  /minha-org  "), "minha-org");
});

test("squad: nome obrigatório de uma linha", () => {
  assert.deepEqual(validarSquad({ nome: " Pagamentos ", descricao: "" }), { nome: "Pagamentos", descricao: null });
  assert.throws(() => validarSquad({ nome: "x" }));
  assert.throws(() => validarSquad({ nome: "a\nb" }));
});

test("origem: grupo no GitLab, org (sem barra) no GitHub", () => {
  assert.deepEqual(validarOrigem({ provedor: "gl", caminho: "squad-a/backend" }, provs), { provedor: "gl", tipo: "grupo", caminho: "squad-a/backend", incluir_subgrupos: true });
  assert.equal(validarOrigem({ provedor: "gh", caminho: "https://github.com/minha-org" }, provs).tipo, "org");
  assert.throws(() => validarOrigem({ provedor: "gh", caminho: "org/repo" }, provs), /org/);
  assert.throws(() => validarOrigem({ provedor: "x", caminho: "a" }, provs), /provedor/);
  assert.throws(() => validarOrigem({ provedor: "gl", caminho: "../etc" }, provs), /caminho/);
});

test("repositório: papel conhecido, 'outro' exige descrição, GitHub é dono/repo", () => {
  const r = validarRepositorio({ provedor: "gl", caminho: "devops/iac/inventario-infra", papel: "configuracao", descricao: "  roles   dos hosts " }, provs);
  assert.equal(r.descricao, "roles dos hosts");
  assert.equal(r.vigiar, true);
  assert.throws(() => validarRepositorio({ provedor: "gl", caminho: "ansible", papel: "configuracao" }, provs), /grupo\/projeto/);
  assert.throws(() => validarRepositorio({ provedor: "gl", caminho: "a/b", papel: "banco" }, provs), /papel/);
  assert.throws(() => validarRepositorio({ provedor: "gl", caminho: "a/b", papel: "outro" }, provs), /outro/);
  assert.throws(() => validarRepositorio({ provedor: "gh", caminho: "a/b/c", papel: "gitops" }, provs), /dono\/repo/);
});

test("mapa para a missão: papel por extenso, ramo e squads; vazio sem cadastro", () => {
  assert.equal(textoDoMapa([], []), "");
  const t = textoDoMapa(
    [{ provedor: "gl", caminho: "devops/iac/inventario-infra", papel: "configuracao", descricao: "roles dos hosts", ramo_padrao: "master", url: null }],
    [{ nome: "Pagamentos", origens: ["pagamentos"] }], () => "GitLab interno");
  assert.match(t, /gerência de configuração \(ex\.: ansible\): devops\/iac\/inventario-infra \(GitLab interno, ramo master\)\. roles dos hosts/);
  assert.match(t, /- Pagamentos: pagamentos/);
  assert.match(t, /sempre por MR/);
});

test("provedores: total do x-total e leitura do repositório", () => {
  assert.equal(lerTotal(new Headers({ "x-total": "37" })), 37);
  assert.equal(lerTotal(new Headers({})), null);
  assert.deepEqual(repoDoGitlab({ id: 1300, web_url: "https://g/x", default_branch: "master", description: "", archived: false }),
    { externo_id: "1300", url: "https://g/x", ramo_padrao: "master", descricao: null, arquivado: false });
  assert.equal(repoDoGithub({ id: 9, html_url: "https://github.com/o/r", default_branch: "main", archived: true }).arquivado, true);
});
