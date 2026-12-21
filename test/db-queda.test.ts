/** O Postgres reinicia (uma atualização do sistema, por exemplo): o Atlas espera, em vez de cair com os agentes junto. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { comBancoDeVolta, vigiarConexoes } from "../src/db/queda.ts";

const erro = (code: string) => Object.assign(new Error(code), { code });

test("banco fora do ar: tenta de novo até ele voltar, porque a consulta nem começou", async () => {
  for (const code of ["ECONNREFUSED", "57P03"]) {
    let n = 0;
    assert.equal(await comBancoDeVolta(async () => { if (++n < 4) throw erro(code); return "ok"; }, { prazoMs: 1000, esperaMs: 1 }), "ok");
    assert.equal(n, 4, code);
  }
});

test("erro da própria consulta, ou conexão cortada no meio dela, não se repete: ela pode ter sido feita", async () => {
  for (const code of ["23514", "42P01", "57P01", "ECONNRESET"]) {
    let n = 0;
    await assert.rejects(comBancoDeVolta(async () => { n++; throw erro(code); }, { prazoMs: 1000, esperaMs: 1 }), { code });
    assert.equal(n, 1, code);
  }
});

test("banco que não volta: desiste no prazo, com o erro de verdade", async () => {
  await assert.rejects(comBancoDeVolta(async () => { throw erro("ECONNREFUSED"); }, { prazoMs: 20, esperaMs: 5 }), { code: "ECONNREFUSED" });
});

test("conexão parada que o banco derruba: fica no registro, não derruba o processo", () => {
  const pool = new EventEmitter(), linhas: string[] = [];
  vigiarConexoes(pool as any, (l) => linhas.push(l));
  assert.doesNotThrow(() => pool.emit("error", erro("57P01")));
  assert.match(linhas[0], /Postgres/);
});

test("toda conexão de vida longa é vigiada", async () => {
  const { readFileSync } = await import("node:fs");
  for (const arq of ["src/db/client.ts", "src/entrada/banco.ts"]) assert.match(readFileSync(new URL(`../${arq}`, import.meta.url), "utf8"), /vigiarConexoes\(pool\)/, arq);
});

test("a escuta da transmissão ao vivo insiste até o banco voltar", async () => {
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("../src/core/server.ts", import.meta.url), "utf8"), /escutarEventos\(\)\.catch\(deNovo\)/);
});
