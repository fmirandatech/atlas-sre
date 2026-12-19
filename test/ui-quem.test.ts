import { test } from "node:test";
import assert from "node:assert/strict";
import { quemAgiu } from "../ui/src/quem.ts";

test("quemAgiu: você, a conta, o operador da configuração, ou 'o operador'", () => {
  assert.equal(quemAgiu({ conta: "maria" }, "Maria Silva", "maria"), "Você");
  assert.equal(quemAgiu({ conta: "bruno" }, "Maria Silva", "maria"), "bruno");
  assert.equal(quemAgiu({ conta: null }, "Maria Silva", null), "Maria Silva");
  assert.equal(quemAgiu({}, "", null), "o operador");
  assert.equal(quemAgiu({ conta: null }, "o operador", null), "o operador");
});
