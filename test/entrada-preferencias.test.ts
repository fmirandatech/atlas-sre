import { test } from "node:test";
import assert from "node:assert/strict";
import { preferenciaEfetiva, aplicarNoPacote } from "../src/entrada/preferencias.ts";

const geral = { funcao: "devops", ponte: ["missoes", "alertas"], pacotes: {} as Record<string, any> };

test("sem nada no pacote: vale o papel e a Ponte gerais", () => {
  assert.deepEqual(preferenciaEfetiva(geral, "loja"), { funcao: "devops", ponte: ["missoes", "alertas"], funcao_geral: "devops", do_pacote: false });
  assert.deepEqual(preferenciaEfetiva(geral, null), { funcao: "devops", ponte: ["missoes", "alertas"], funcao_geral: "devops", do_pacote: false });
});

test("papel do pacote vence; a Ponte geral não vale para outro papel; a Ponte do pacote vence", () => {
  const p = { ...geral, pacotes: { loja: { funcao: "dev" }, api: { funcao: "dev", ponte: ["ci"] }, wiki: { ponte: ["missoes"] } } };
  assert.deepEqual(preferenciaEfetiva(p, "loja"), { funcao: "dev", ponte: null, funcao_geral: "devops", do_pacote: true });
  assert.deepEqual(preferenciaEfetiva(p, "api"), { funcao: "dev", ponte: ["ci"], funcao_geral: "devops", do_pacote: true });
  assert.deepEqual(preferenciaEfetiva(p, "wiki"), { funcao: "devops", ponte: ["missoes"], funcao_geral: "devops", do_pacote: true });
  assert.deepEqual(preferenciaEfetiva(p, "outro"), { funcao: "devops", ponte: ["missoes", "alertas"], funcao_geral: "devops", do_pacote: false });
});

test("aplicarNoPacote: grava só o que veio; trocar o papel zera a Ponte do pacote; limpar volta ao geral", () => {
  let m = aplicarNoPacote({}, "loja", { funcao: "dev" });
  assert.deepEqual(m, { loja: { funcao: "dev" } });
  m = aplicarNoPacote(m, "loja", { ponte: ["ci", "missoes"] });
  assert.deepEqual(m, { loja: { funcao: "dev", ponte: ["ci", "missoes"] } });
  m = aplicarNoPacote(m, "loja", { funcao: "techlead" });
  assert.deepEqual(m, { loja: { funcao: "techlead" } });
  m = aplicarNoPacote(m, "loja", { funcao: "dev", ponte: ["ci"] });
  assert.deepEqual(m, { loja: { funcao: "dev", ponte: ["ci"] } });
  assert.deepEqual(aplicarNoPacote({ ...m, api: { funcao: "dev" } }, "loja", { limpar: true }), { api: { funcao: "dev" } });
});
