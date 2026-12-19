/** atlas.config.yaml: padrão, mescla campo a campo e sobrescrita pelo ambiente. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mesclar, PADRAO } from "../src/core/configuracao.ts";

test("arquivo vazio = padrão, sem pacote (modo demonstração)", () => {
  assert.deepEqual(mesclar({}), PADRAO);
  assert.deepEqual(mesclar(null).pacotes, []);
});

test("perfis do claude mesclam com o padrão", () => {
  const c = mesclar({ motores: { claude: { perfis: { forte: "claude-sonnet-5" } } } });
  assert.deepEqual(c.motores.claude.perfis, { rapido: "haiku", forte: "claude-sonnet-5", maximo: "opus" });
});

test("ATLAS_PACOTES sobrescreve a lista; vazio desliga todos", () => {
  assert.deepEqual(mesclar({ pacotes: ["exemplo"] }, { ATLAS_PACOTES: "" }).pacotes, []);
  assert.deepEqual(mesclar({ pacotes: ["exemplo"] }, { ATLAS_PACOTES: "a, b" }).pacotes, [{ id: "a" }, { id: "b" }]);
});

test("nome de pacote com caminho é recusado", () => {
  assert.throws(() => mesclar({ pacotes: ["../x"] }));
});

test("modelo do motor próprio pelo ambiente vence o arquivo", () => {
  const c = mesclar({ motores: { proprio: { perfis: { forte: "a" } } } }, { ATLAS_PROPRIO_MODELO_FORTE: "b" });
  assert.equal(c.motores.proprio.perfis.forte, "b");
});
