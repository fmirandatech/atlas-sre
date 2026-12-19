import { test } from "node:test";
import assert from "node:assert/strict";
import { juntarContagens, linhaDoPacote } from "../ui/src/notificacoes.ts";

const a = { id: "a", nome: "Cliente A" }, b = { id: "b", nome: "Cliente B" }, c = { id: "c", nome: "Cliente C" };

test("soma o aguardando no total, na ordem do registro", () => {
  const r = juntarContagens([
    { pacote: a, contagens: { aguardando: 1, rodando: 2, concluidas_24h: 0 } },
    { pacote: b, contagens: { aguardando: 3, rodando: 0, concluidas_24h: 5 } },
  ]);
  assert.equal(r.total, 4);
  assert.deepEqual(r.itens.map((i) => i.id), ["a", "b"]);
});

test("pacote sem resposta fica fora do ar e não soma", () => {
  const r = juntarContagens([
    { pacote: a, contagens: { aguardando: 1, rodando: 0, concluidas_24h: 0 } },
    { pacote: c, contagens: null },
  ]);
  assert.equal(r.total, 1);
  assert.equal(r.itens[1].fora, true);
});

test("a linha do pacote só tem nome e números", () => {
  assert.equal(linhaDoPacote({ id: "a", nome: "Cliente A", aguardando: 1, rodando: 2, concluidas_24h: 0, fora: false }), "Cliente A · 1 aprovação aguardando · 2 missões rodando");
  assert.equal(linhaDoPacote({ id: "a", nome: "Cliente A", aguardando: 0, rodando: 0, concluidas_24h: 3, fora: false }), "Cliente A · 3 missões concluídas nas últimas 24 h");
  assert.equal(linhaDoPacote({ id: "a", nome: "Cliente A", aguardando: 0, rodando: 0, concluidas_24h: 0, fora: false }), "Cliente A · nada pendente");
  assert.equal(linhaDoPacote({ id: "c", nome: "Cliente C", aguardando: 0, rodando: 0, concluidas_24h: 0, fora: true }), "Cliente C · fora do ar");
});
