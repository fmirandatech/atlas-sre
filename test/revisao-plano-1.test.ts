import { test } from "node:test";
import assert from "node:assert/strict";
import { PADRAO_DB } from "../src/config.ts";
import { temConvencao } from "../ui/src/nome-host.ts";

test("o banco padrão é neutro, nunca o banco compartilhado de outro sistema", () => {
  assert.deepEqual(PADRAO_DB, { database: "atlas", user: "atlas" });
});

test("sem convenção de nomes declarada, a Ponte não sugere uma", () => {
  assert.equal(temConvencao, false);
});
