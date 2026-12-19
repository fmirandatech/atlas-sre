import { test } from "node:test";
import assert from "node:assert/strict";
import { origemPermitida } from "../src/agentd/server.ts";
import { CHAVES_CONTAGENS } from "../src/core/contagens.ts";

const proprias = new Set(["http://localhost:8788", "http://127.0.0.1:8788"]);
const outros = new Set(["http://localhost:8798", "http://127.0.0.1:8798"]);

test("a própria Ponte acessa tudo", () => {
  assert.ok(origemPermitida("http://localhost:8788", "/missoes", proprias, outros));
  assert.ok(origemPermitida("http://localhost:8788", "/contagens", proprias, outros));
});

test("Ponte de outro pacote: /contagens sim, o resto não", () => {
  assert.ok(origemPermitida("http://localhost:8798", "/contagens", proprias, outros));
  for (const rota of ["/missoes", "/aprovacoes", "/transmissao", "/sobre", "/contagens/x"]) {
    assert.equal(origemPermitida("http://localhost:8798", rota, proprias, outros), false, rota);
  }
});

test("origem desconhecida: nada, nem /contagens", () => {
  assert.equal(origemPermitida("http://localhost:9999", "/contagens", proprias, outros), false);
  assert.equal(origemPermitida("", "/contagens", proprias, outros), false);
});

test("contagens só têm números, com as chaves combinadas", () => {
  assert.deepEqual(CHAVES_CONTAGENS, ["aguardando", "rodando", "concluidas_24h"]);
});
