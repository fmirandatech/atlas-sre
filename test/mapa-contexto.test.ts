/** Contexto do mapa: o nível escolhido filtra os painéis da Ponte. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { contextoDoNivel, noContexto, UNIVERSO } from "../ui/src/mapa/contexto.ts";
import type { ClusterMapa } from "../ui/src/mapa/organizar.ts";

const h = (hostname: string) => ({ hostname, papel: null, pior: "ok" as const });
const cl = (cluster: string, ambiente: string, hosts: string[]): ClusterMapa =>
  ({ cluster, ambiente, classe: "x", pior: "ok", total: hosts.length, com_telemetria: 1, hosts: hosts.map(h) });
const todos = [
  cl("swarm-dev", "dev", ["Host-Exemplo-01"]), cl("swarm-prod", "prod", ["Host-Exemplo-02", "Host-Exemplo-03"]),
  cl("k8s-loja-prod", "prod", ["Host-Exemplo-04"]), cl("swarm-stg", "staging", ["Host-Exemplo-05"]),
];

test("universo deixa tudo passar", () => {
  assert.equal(contextoDoNivel({ tipo: "universo" }, todos, "ambiente"), UNIVERSO);
  assert.ok(noContexto(UNIVERSO, { texto: "qualquer coisa" }));
});

test("galáxia PRD: clusters e hosts do ambiente", () => {
  const c = contextoDoNivel({ tipo: "galaxia", galaxia: "amb:prod" }, todos, "ambiente");
  assert.deepEqual(c.trilha, ["Ambiente PRD"]);
  assert.deepEqual([...c.clusters].sort(), ["k8s-loja-prod", "swarm-prod"]);
  assert.ok(noContexto(c, { cluster: "swarm-prod" }));
  assert.ok(noContexto(c, { hostname: "host-exemplo-02" }));
  assert.ok(noContexto(c, { texto: "Já faz 90 dias que mandei o diagnóstico do load do Host-Exemplo-03" }));
  assert.ok(noContexto(c, { texto: "deploy no k8s-loja-prod travado" }));
  assert.ok(!noContexto(c, { cluster: "swarm-dev", hostname: "Host-Exemplo-01" }));
  assert.ok(!noContexto(c, { texto: "load do Host-Exemplo-05" }));
  assert.ok(!noContexto(c, {}));
});

test("cluster: só ele", () => {
  const c = contextoDoNivel({ tipo: "cluster", galaxia: "amb:prod", cluster: "swarm-prod" }, todos, "ambiente");
  assert.deepEqual(c.trilha, ["Ambiente PRD", "swarm-prod"]);
  assert.ok(noContexto(c, { hostname: "Host-Exemplo-02" }));
  assert.ok(!noContexto(c, { cluster: "k8s-loja-prod" }));
});

test("nível que não existe mais volta ao universo", () => {
  assert.equal(contextoDoNivel({ tipo: "galaxia", galaxia: "amb:nada" }, todos, "ambiente"), UNIVERSO);
});
