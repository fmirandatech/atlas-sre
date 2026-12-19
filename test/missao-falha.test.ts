import { test } from "node:test";
import assert from "node:assert/strict";
import { protegerRodada } from "../src/core/missao-protegida.ts";

test("uma rodada que lança vira falha da missão, sem derrubar o processo", async () => {
  const falhas: [number, string][] = [];
  await protegerRodada(7, async () => { throw new Error("o ambiente do pacote (mise) não carregou"); }, async (id, msg) => { falhas.push([id, msg]); });
  assert.deepEqual(falhas, [[7, "o ambiente do pacote (mise) não carregou"]]);
  let rodou = false;
  await protegerRodada(8, async () => { rodou = true; }, async () => { throw new Error("não devia"); });
  assert.equal(rodou, true);
  // até a falha ao registrar a falha não escapa
  await protegerRodada(9, async () => { throw new Error("x"); }, async () => { throw new Error("banco fora"); });
});

test("mise sem confiança: a mensagem diz o que é e o que fazer, não 'Run with --verbose'", async () => {
  const { motivoDoMise } = await import("../src/core/motores/ambiente.ts");
  const stderr = "mise ERROR error parsing config file: ~/x/.mise.toml\nmise ERROR Config files in ~/x/.mise.toml are not trusted.\nmise ERROR Run with --verbose";
  assert.match(motivoDoMise(stderr, "/home/u/x"), /não marcou como confiável.*mise trust \/home\/u\/x/);
  assert.match(motivoDoMise("mise ERROR algo\nmise ERROR outra coisa", "/p"), /outra coisa/);
});
