/** Mapa estelar: ordem das galáxias, fileiras por tecnologia e órbitas por papel. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { galaxias, sistemaDaGalaxia, orbitasDoCluster, tecnologiaDe, piorDe, alvoDaMissao, nomeCurto, type ClusterMapa } from "../ui/src/mapa/organizar.ts";

const cl = (cluster: string, ambiente: string, pior: any = "ok", hosts: any[] = []): ClusterMapa =>
  ({ cluster, ambiente, classe: ambiente === "prod" ? "prod" : "nao-prod", pior, total: hosts.length || 3, com_telemetria: 3, hosts });

const todos = [
  cl("swarm-prod", "prod", "warn"), cl("k8s-loja-prod", "prod"), cl("rabbitmq_prod", "prod"), cl("swarm-ops", "prod"),
  cl("swarm-stg", "staging"), cl("k8s-vitrine-staging", "staging", "crit"), cl("swarm-dev", "dev"), cl("batch_notas-prod", "prod"),
];

test("por ambiente: DEV, HMG, PRD da esquerda para a direita", () => {
  const gs = galaxias(todos, "ambiente");
  assert.deepEqual(gs.map((g) => g.titulo), ["Ambiente DEV", "Ambiente HMG", "Ambiente PRD"]);
  assert.ok(gs[0].x < gs[1].x && gs[1].x < gs[2].x);
  assert.equal(gs[1].pior, "crit");
});

test("por tecnologia e ambiente: só as combinações que existem, linhas na ordem das tecnologias", () => {
  const gs = galaxias(todos, "tecnologia");
  // O título é "<tecnologia> <ambiente>", gerado pelo código.
  const t = (tec: string, amb: string) => `${tec} ${amb}`;
  assert.deepEqual(gs.map((g) => g.titulo), [t("Kubernetes", "HMG"), t("Kubernetes", "PRD"), t("Swarm", "DEV"), t("Swarm", "HMG"), t("Swarm", "PRD"), t("Mensageria e dados", "PRD"), t("Outros serviços", "PRD")]);
  const z = (x: string) => gs.find((g) => g.titulo === x)!.z;
  assert.ok(z(t("Kubernetes", "PRD")) < z(t("Swarm", "PRD")) && z(t("Swarm", "PRD")) < z(t("Mensageria e dados", "PRD")));
});

test("galáxia PRD: fileiras por tecnologia, clusters por nome", () => {
  const prd = galaxias(todos, "ambiente").find((g) => g.ambiente === "prod")!;
  const s = sistemaDaGalaxia(prd);
  assert.deepEqual(s.fileiras.map((f) => f.titulo), ["Kubernetes", "Swarm", "Mensageria e dados", "Outros serviços"]);
  const swarm = s.estrelas.filter((e) => tecnologiaDe(e.c.cluster) === "swarm");
  assert.deepEqual(swarm.map((e) => e.c.cluster), ["swarm-ops", "swarm-prod"]);
  assert.ok(swarm[0].x < swarm[1].x);
});

test("cluster: managers por dentro, workers depois, o resto por fora", () => {
  const c = cl("swarm-prod", "prod", "ok", [
    { hostname: "B3", papel: "workers", pior: "ok" }, { hostname: "B1", papel: "managers", pior: "ok" },
    { hostname: "B9", papel: "nginx", pior: "warn" }, { hostname: "B2", papel: "workers", pior: "ok" },
  ]);
  const o = orbitasDoCluster(c);
  assert.deepEqual(o.aneis.map((a) => a.nome), ["managers e masters", "workers", "outros papéis"]);
  const raio = (h: string) => o.planetas.find((p) => p.h.hostname === h)!.raio;
  assert.ok(raio("B1") < raio("B2") && raio("B2") < raio("B9"));
});

test("pior estado e alvo da missão", () => {
  assert.equal(piorDe(["ok", "no-data"]), "ok");
  assert.equal(piorDe(["no-data", "no-data"]), "no-data");
  const cs = [cl("swarm-ops", "prod", "ok", [{ hostname: "Host-Exemplo-06", papel: "workers", pior: "ok" }])];
  assert.deepEqual(alvoDaMissao("host:Host-Exemplo-06", cs), { cluster: "swarm-ops", host: "Host-Exemplo-06" });
  assert.equal(alvoDaMissao("algo", cs), null);
});

test("nome curto tira o ambiente e o prefixo da tecnologia", () => {
  assert.equal(nomeCurto("rabbitmq_prod_pedidos_destino"), "rabbitmq pedidos destino");
  assert.equal(nomeCurto("k8s-estoque-prod"), "estoque");
  assert.equal(nomeCurto("swarm-lab-demo"), "swarm lab demo");
  assert.equal(nomeCurto("cron_legado-prod"), "cron legado");
});

test("tela em pé: os ambientes viram uma coluna (em profundidade), com folga para o rótulo de cada um", () => {
  const gs = galaxias(todos, "ambiente", true);
  assert.ok(gs.every((g) => g.x === 0), "todos no centro, na horizontal");
  const zs = gs.map((g) => g.z);
  assert.deepEqual(zs, [...zs].sort((a, b) => a - b), "DEV, HMG e PRD de cima para baixo");
  for (let i = 1; i < gs.length; i++) assert.ok(gs[i].z - gs[i - 1].z >= gs[i].raio * 2 + 2, "o rótulo (abaixo do disco) não encosta no próximo");
  assert.deepEqual(galaxias(todos, "ambiente").map((g) => g.z), gs.map(() => 0), "deitada, segue em linha");
});
