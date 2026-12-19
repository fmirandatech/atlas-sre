import { test } from "node:test";
import assert from "node:assert/strict";
import { vistaDoDiario, empilharNota } from "../ui/src/estacoes-logica.ts";

test("vistaDoDiario: sem nota escolhida pelo operador, a tela estreita mostra a lista", () => {
  assert.equal(vistaDoDiario(false, null), "lista");
  // A nota mais recente abre sozinha, mas no celular a lista continua à frente.
  assert.equal(vistaDoDiario(false, "Sessoes/a.md"), "lista");
});

test("vistaDoDiario: com nota escolhida, a tela estreita mostra o leitor", () => {
  assert.equal(vistaDoDiario(true, "Sessoes/a.md"), "leitor");
  // Escolheu, mas a pilha esvaziou: volta para a lista em vez de um leitor vazio.
  assert.equal(vistaDoDiario(true, null), "lista");
});

test("empilharNota: não repete a nota do topo e guarda no máximo 30", () => {
  assert.deepEqual(empilharNota([], "a"), ["a"]);
  assert.deepEqual(empilharNota(["a"], "a"), ["a"]);
  assert.deepEqual(empilharNota(["a"], "b"), ["a", "b"]);
  const cheia = Array.from({ length: 30 }, (_, i) => `n${i}`);
  const depois = empilharNota(cheia, "nova");
  assert.equal(depois.length, 30);
  assert.equal(depois[0], "n1");
  assert.equal(depois.at(-1), "nova");
});
