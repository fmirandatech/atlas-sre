/** Conectar um terminal à conta: código digitado na tela, chave entregue uma vez, só o hash guardado. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { novoCodigo, normalizarCodigo, formatoDaChave, hashDaChave, PRAZO_CONEXAO_MS, DIAS_SEM_USO } from "../src/entrada/terminais.ts";

test("o código tem 6 letras e números sem os que se confundem, e aceita ser digitado de qualquer jeito", () => {
  for (let i = 0; i < 200; i++) {
    const c = novoCodigo();
    assert.match(c, /^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/);
    assert.equal(normalizarCodigo(c.toLowerCase().replace("-", " ")), c);
  }
  assert.equal(normalizarCodigo("7kq m2p"), "7KQ-M2P");
  assert.equal(normalizarCodigo("7KQM2"), null);
  assert.equal(normalizarCodigo("0KQ-M2P"), null);   // 0 não existe no alfabeto
  assert.equal(normalizarCodigo(undefined), null);
});

test("a chave tem formato próprio; o banco guarda só o hash, que não contém a chave", () => {
  const { chave, hash } = formatoDaChave();
  assert.match(chave, /^atl_[A-Za-z0-9_-]{43}$/);
  assert.equal(hash.length, 32);
  assert.ok(!hash.toString("hex").includes(chave.slice(4, 20)));
  assert.deepEqual(hashDaChave(chave), hash);
  assert.equal(hashDaChave("atl_curta"), null);
  assert.equal(hashDaChave("Bearer " + chave), null);
});

test("os prazos do desenho", () => {
  assert.equal(PRAZO_CONEXAO_MS, 10 * 60_000);
  assert.equal(DIAS_SEM_USO, 90);
});
