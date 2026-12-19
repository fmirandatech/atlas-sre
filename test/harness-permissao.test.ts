import { test } from "node:test";
import assert from "node:assert/strict";
import { modoDoHarness, textoDoPedido } from "../src/core/harness.ts";

test("modo do harness a partir da autonomia e da fase", () => {
  assert.equal(modoDoHarness("leitura", null), "plan");
  assert.equal(modoDoHarness("plano", "plano"), "plan");
  assert.equal(modoDoHarness("plano", "execucao"), "default");
  assert.equal(modoDoHarness("propoe", null), "default");
  assert.equal(modoDoHarness("auto-nao-prod", null), "default");
  assert.equal(modoDoHarness("aceita-edicoes", null), "acceptEdits");
  assert.equal(modoDoHarness("auto", null), "auto");
  assert.equal(modoDoHarness("livre", null), "bypassPermissions");
  assert.equal(modoDoHarness("qualquer", null), "default");
});

test("texto do pedido: comando, diferença da edição, começo do arquivo novo", () => {
  assert.equal(textoDoPedido("Bash", { command: "pnpm test", description: "roda os testes" }), "$ pnpm test\n# roda os testes");
  const e = textoDoPedido("Edit", { file_path: "/p/a.ts", old_string: "x * 1.1", new_string: "x * 1.2" });
  assert.match(e, /^--- \/p\/a\.ts/m); assert.match(e, /^-x \* 1\.1$/m); assert.match(e, /^\+x \* 1\.2$/m);
  const w = textoDoPedido("Write", { file_path: "/p/n.ts", content: Array.from({ length: 100 }, (_, i) => `l${i}`).join("\n") });
  assert.match(w, /\/p\/n\.ts \(arquivo novo ou substituído, 100 linhas\)/); assert.match(w, /\+l0/); assert.doesNotMatch(w, /\+l99/);
  assert.match(textoDoPedido("WebFetch", { url: "https://x" }), /https:\/\/x/);
});
