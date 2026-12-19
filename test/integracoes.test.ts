import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classificarFerramenta, nomeReexposto, lerConfigIntegracoes, validarCli } from "../src/mcp/integracoes.ts";

test("o arquivo do pacote vence a anotação, nos dois sentidos", () => {
  const cfg = { jira: { leitura: ["comentar"], escrita: ["buscar"] } };
  assert.equal(classificarFerramenta("jira", { name: "comentar" }, cfg), "leitura");
  assert.equal(classificarFerramenta("jira", { name: "buscar", annotations: { readOnlyHint: true } }, cfg), "escrita");
});

test("readOnlyHint dá leitura; sem nada, escrita", () => {
  assert.equal(classificarFerramenta("g", { name: "q", annotations: { readOnlyHint: true } }, {}), "leitura");
  assert.equal(classificarFerramenta("g", { name: "q" }, {}), "escrita");
  assert.equal(classificarFerramenta("g", { name: "q", annotations: { readOnlyHint: false } }, {}), "escrita");
});

test("nome reexposto: só [a-z0-9_] e até 64 caracteres", () => {
  assert.equal(nomeReexposto("grafana-x", "query.range"), "mcp__atlas__grafana_x__query_range");
  assert.equal(nomeReexposto("Jira", "buscarIssue"), "mcp__atlas__jira__buscarissue");
  assert.equal(nomeReexposto("s", "f".repeat(60)), null);
});

test("config de integrações: com e sem arquivo", () => {
  const sem = mkdtempSync(join(tmpdir(), "integ-"));
  const p = lerConfigIntegracoes(sem);
  assert.deepEqual(p.integracoes, {});
  assert.deepEqual(p.clis, ["gh", "glab", "kubectl", "aws", "az", "gcloud", "terraform", "helm"]);
  const com = mkdtempSync(join(tmpdir(), "integ-"));
  mkdirSync(join(com, ".atlas"));
  writeFileSync(join(com, ".atlas", "pacote.yaml"), "nome: X\nintegracoes:\n  jira: { leitura: [buscar] }\nclis: [kubectl]\n");
  const r = lerConfigIntegracoes(com);
  assert.deepEqual(r.integracoes, { jira: { leitura: ["buscar"] } });
  assert.deepEqual(r.clis, ["kubectl"]);
});

test("executar_cli: sem shell, só programas da lista e sem caminho", () => {
  const ok = ["kubectl", "gh"];
  assert.equal(validarCli("kubectl", ["get", "pods", "-n", "x"], ok), null);
  assert.match(validarCli("bash", ["-c", "x"], ok)!, /bash/);
  for (const a of ["get;rm", "a|b", "a&&b", "$(id)", "`id`", "a>b", "a<b"]) assert.ok(validarCli("kubectl", ["get", a], ok), a);
  assert.ok(validarCli("/bin/kubectl", ["get"], ok));
  assert.ok(validarCli("../kubectl", ["get"], ok));
});

// ---- Revisão final do 2C ----
import { destrutivoCli, alvoDaCli, expandirVariaveis } from "../src/mcp/integracoes.ts";

test("validarCli: flag que troca credencial ou destino é recusada", () => {
  const env = { KUBECONFIG: "/p/kube", HOME: "/h" };
  for (const args of [["get", "pods", "--kubeconfig=/outro/kube"], ["get", "pods", "--kubeconfig", "/outro"], ["get", "pods", "--server=https://x"],
    ["get", "pods", "-s", "https://x"], ["get", "pods", "--token", "t"], ["get", "pods", "--as=admin"], ["get", "pods", "--insecure-skip-tls-verify"],
    ["get", "pods", "--certificate-authority=/x"], ["get", "pods", "--client-key=/x"]]) {
    assert.match(validarCli("kubectl", args, ["kubectl"], env) ?? "", /credencial|destino/, args.join(" "));
  }
  assert.match(validarCli("helm", ["list", "--kube-apiserver=https://x"], ["helm"], env) ?? "", /credencial|destino/);
  assert.match(validarCli("aws", ["s3", "ls", "--endpoint-url", "https://x"], ["aws"], { AWS_CONFIG_FILE: "/p/aws" }) ?? "", /credencial|destino/);
  assert.equal(validarCli("kubectl", ["get", "pods", "--context", "c1", "-n", "x"], ["kubectl"], env), null);
});

test("validarCli: CLI sem a credencial declarada pelo pacote é recusada", () => {
  assert.match(validarCli("kubectl", ["get", "pods"], ["kubectl"], { HOME: "/h" }) ?? "", /KUBECONFIG/);
  assert.match(validarCli("helm", ["list"], ["helm"], {}) ?? "", /KUBECONFIG/);
  assert.match(validarCli("aws", ["s3", "ls"], ["aws"], {}) ?? "", /AWS_CONFIG_FILE/);
  assert.match(validarCli("glab", ["mr", "list"], ["glab"], {}) ?? "", /GLAB_CONFIG_DIR/);
  assert.match(validarCli("gh", ["pr", "list"], ["gh"], {}) ?? "", /GH_CONFIG_DIR/);
  assert.equal(validarCli("glab", ["mr", "list"], ["glab"], { GLAB_CONFIG_DIR: "/p/glab" }), null);
});

test("destrutivoCli: apagar, desinstalar, destruir e instalar plugin são negados", () => {
  for (const [p, a] of [["kubectl", ["delete", "ns", "prod"]], ["kubectl", ["-n", "x", "delete", "pod", "y"]], ["kubectl", ["drain", "n1"]],
    ["helm", ["uninstall", "r"]], ["aws", ["s3", "rm", "s3://b", "--recursive"]], ["aws", ["ec2", "terminate-instances", "--instance-ids", "i"]],
    ["aws", ["rds", "delete-db-instance"]], ["glab", ["api", "-X", "DELETE", "projects/1"]], ["gh", ["api", "--method=DELETE", "x"]],
    ["gh", ["repo", "delete", "o/r"]], ["terraform", ["destroy"]], ["terraform", ["apply", "-destroy"]], ["helm", ["plugin", "install", "https://x"]],
    ["gh", ["extension", "install", "x/y"]]] as [string, string[]][]) {
    assert.ok(destrutivoCli(p, a), `${p} ${a.join(" ")}`);
  }
  assert.equal(destrutivoCli("kubectl", ["get", "pods", "-l", "app=delete"]), null);
  assert.equal(destrutivoCli("glab", ["mr", "list"]), null);
});

test("alvoDaCli: um alvo por pacote e por programa, no formato do portão", () => {
  assert.equal(alvoDaCli("cliente-a", "kubectl"), "LOCAL-CLIENTE-A-KUBECTL");
  assert.match(alvoDaCli("um-pacote-de-nome-bem-comprido", "terraform"), /^[A-Z0-9][A-Z0-9-]{2,30}$/);
});

test("expandirVariaveis: ${VAR} e ${VAR:-padrão} pelo ambiente do pacote", () => {
  const env = { JIRA_TOKEN: "abc" };
  assert.equal(expandirVariaveis("Bearer ${JIRA_TOKEN}", env), "Bearer abc");
  assert.equal(expandirVariaveis("${NAO_HA:-x}", env), "x");
  assert.equal(expandirVariaveis("${NAO_HA}", env), "");
  assert.equal(expandirVariaveis("sem nada", env), "sem nada");
});
