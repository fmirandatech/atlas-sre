import { test } from "node:test";
import assert from "node:assert/strict";
import { textoDoEstado, passosDaAtivacao, ativacaoTerminou } from "../ui/src/pacotes-logica.ts";

const p = { id: "cliente-b", nome: "Cliente B", banco: "atlas_cliente_b", porta_web: 8808, pasta: "/w/b" };

test("passosDaAtivacao diz o banco, o usuário, os serviços e o endereço", () => {
  const t = passosDaAtivacao(p, "http://localhost:8780/cliente-b/").join("\n");
  assert.match(t, /banco atlas_cliente_b/);
  assert.match(t, /usuário atlas_cliente_b/);
  assert.match(t, /atlas-core@cliente-b/);
  assert.match(t, /em http:\/\/localhost:8780\/cliente-b\/\./);
  assert.doesNotMatch(t, /8808/, "atrás da entrada, a porta interna não abre");
});

test("textoDoEstado: no ar, parado, ativando e falha com o passo", () => {
  assert.equal(textoDoEstado({ estado: "active", provisionamento: { passo: "no ar", ok: true } }), "no ar");
  assert.equal(textoDoEstado({ estado: "inactive", provisionamento: null }), "parado (ainda não ativado)");
  assert.equal(textoDoEstado({ estado: "inactive", provisionamento: { passo: "banco do pacote", ok: true } }), "ativando: banco do pacote");
  assert.equal(textoDoEstado({ estado: "inactive", provisionamento: { passo: "schema do pacote", ok: false, erro: "x" } }), "falhou em schema do pacote: x");
  assert.equal(textoDoEstado({ estado: "failed", provisionamento: { passo: "no ar", ok: true } }), "parado (o serviço caiu; veja o journal)");
});

test("ativacaoTerminou: no ar ou falha", () => {
  assert.equal(ativacaoTerminou({ estado: "active", provisionamento: { passo: "no ar", ok: true } }), true);
  assert.equal(ativacaoTerminou({ estado: "inactive", provisionamento: { passo: "x", ok: false } }), true);
  assert.equal(ativacaoTerminou({ estado: "inactive", provisionamento: { passo: "banco do pacote", ok: true } }), false);
});

import { acompanhamentoTerminou } from "../ui/src/pacotes-logica.ts";
test("acompanhamentoTerminou: só a tentativa nova do pacote ativado conta", () => {
  const desde = "2026-12-17T10:00:00.000Z";
  assert.equal(acompanhamentoTerminou({ estado: "inactive", provisionamento: null }, desde), false);
  assert.equal(acompanhamentoTerminou({ estado: "active", provisionamento: { passo: "no ar", ok: true, quando: "2026-12-17T09:00:00.000Z" } }, desde), false);
  assert.equal(acompanhamentoTerminou({ estado: "inactive", provisionamento: { passo: "x", ok: false, quando: "2026-12-17T09:00:00.000Z" } }, desde), false);
  assert.equal(acompanhamentoTerminou({ estado: "active", provisionamento: { passo: "no ar", ok: true, quando: "2026-12-17T10:00:05.000Z" } }, desde), true);
  assert.equal(acompanhamentoTerminou({ estado: "inactive", provisionamento: { passo: "x", ok: false, quando: "2026-12-17T10:00:05.000Z" } }, desde), true);
});
