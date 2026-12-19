/** Autonomia: fase de plano, automático fora de produção, modelo e raciocínio. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { podeEscrever, normalizarAutonomia, extrairPlano, decidirAutomatico, validarAutomatico, PADRAO_AUTOMATICO, validarPerfil, validarEsforco } from "../src/core/autonomia.ts";

test("escrita: leitura nunca; plano só na execução; propoe e auto sim; valor antigo vira propoe", () => {
  assert.equal(podeEscrever("leitura", null), false);
  assert.equal(podeEscrever("plano", "plano"), false);
  assert.equal(podeEscrever("plano", "plano-pronto"), false);
  assert.equal(podeEscrever("plano", "execucao"), true);
  assert.equal(podeEscrever("propoe", null), true);
  assert.equal(podeEscrever("propoe", "plano"), false);
  assert.equal(podeEscrever("auto-nao-prod", null), true);
  assert.equal(normalizarAutonomia("executa-nao-prod"), "propoe");
  assert.equal(normalizarAutonomia("qualquer"), "leitura");
  for (const m of ["aceita-edicoes", "auto", "livre"]) assert.equal(normalizarAutonomia(m), m);
  assert.equal(podeEscrever("livre", null), true);
});

test("extrai a seção Plano", () => {
  assert.equal(extrairPlano("intro\n## Plano\n1. a\n2. b\n## Riscos e o que fica de fora\nx"), "1. a\n2. b");
  assert.equal(extrairPlano("## plano\n1. só isso"), "1. só isso");
  assert.equal(extrairPlano("sem seção"), "sem seção");
});

const ligado = { ...PADRAO_AUTOMATICO, ligado: true };
const np = { classeHost: "nao-prod", noInventario: true };

test("automático: aprova só regra exata em host não produtivo do inventário", () => {
  assert.equal(decidirAutomatico({ ...np, comando: "docker builder prune -f" }, ligado).ok, true);
  assert.equal(decidirAutomatico({ ...np, comando: "journalctl --vacuum-time=7d" }, ligado).ok, true);
  assert.equal(decidirAutomatico({ ...np, comando: "docker image prune -a -f" }, ligado).ok, false);
  assert.equal(decidirAutomatico({ ...np, comando: "docker builder prune -f && rm -rf /x" }, ligado).ok, false);
  assert.equal(decidirAutomatico({ ...np, comando: "docker builder prune -f > /tmp/x" }, ligado).ok, false);
  assert.equal(decidirAutomatico({ classeHost: "prod", noInventario: true, comando: "docker builder prune -f" }, ligado).ok, false);
  assert.equal(decidirAutomatico({ classeHost: "protegido", noInventario: true, comando: "docker builder prune -f" }, ligado).ok, false);
  assert.equal(decidirAutomatico({ classeHost: "nao-prod", noInventario: false, comando: "docker builder prune -f" }, ligado).ok, false);
  assert.equal(decidirAutomatico({ ...np, comando: "docker builder prune -f" }, PADRAO_AUTOMATICO).ok, false);
  assert.equal(decidirAutomatico({ ...np, catalogo: true }, ligado).ok, true);
  assert.equal(decidirAutomatico({ ...np, catalogo: true }, { ...ligado, catalogo: false }).ok, false);
  assert.equal(decidirAutomatico({ ...np, primeiroAcessoLeitura: true }, ligado).ok, true);
  assert.equal(decidirAutomatico({ classeHost: "prod", noInventario: true, primeiroAcessoLeitura: true }, ligado).ok, false);
});

test("regras: ancoradas, sem coringa largo, compilam", () => {
  assert.deepEqual(validarAutomatico({ ligado: true, comandos: "^df -h$\n\n^uptime$" }).comandos, ["^df -h$", "^uptime$"]);
  assert.throws(() => validarAutomatico({ comandos: ["docker prune"] }), /começar com \^/);
  assert.throws(() => validarAutomatico({ comandos: ["^rm .*$"] }), /larga demais/);
  assert.throws(() => validarAutomatico({ comandos: ["^a($"] }), /inválida/);
});

test("modelo e raciocínio", () => {
  assert.equal(validarPerfil("rapido"), "rapido");
  assert.equal(validarPerfil(""), null);
  assert.throws(() => validarPerfil("turbo"));
  assert.equal(validarEsforco("max"), "max");
  assert.throws(() => validarEsforco("xx"));
});
