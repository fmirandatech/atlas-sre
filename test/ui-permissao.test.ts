/** O cartão de permissão diz exatamente o que o "permitir sempre" grava. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { efeitoDoSempre } from "../ui/src/permissao-logica.ts";

test("permitir sempre: a regra de comando aparece como será gravada (ela pode ser mais ampla que o pedido)", () => {
  assert.equal(efeitoDoSempre([{ type: "addRules", behavior: "allow", rules: [{ toolName: "Bash", ruleContent: "npm test *" }, { toolName: "Read" }] }]),
    "libera Bash(npm test *) e Read");
});

test("permitir sempre numa edição: avisa que passa a aceitar todas as edições, não só esta", () => {
  assert.match(efeitoDoSempre([{ type: "setMode", mode: "acceptEdits", destination: "session" }]), /aceita TODAS as edições de arquivo/);
});

test("permitir sempre: pastas, mais de um efeito, e tipo que o Atlas não conhece não passa calado", () => {
  assert.equal(efeitoDoSempre([{ type: "addDirectories", directories: ["/w/b"] }]), "libera o acesso à pasta /w/b");
  assert.equal(efeitoDoSempre([{ type: "addRules", rules: [{ toolName: "Read" }] }, { type: "addDirectories", directories: ["/a", "/b"] }]), "libera Read; libera o acesso às pastas /a e /b");
  assert.match(efeitoDoSempre([{ type: "novidade", x: 1 }]), /novidade/);
  assert.match(efeitoDoSempre([{ type: "setMode", mode: "outro" }]), /modo "outro"/);
});
