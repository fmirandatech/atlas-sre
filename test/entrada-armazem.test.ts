import { test } from "node:test";
import assert from "node:assert/strict";
import { armazemDoBanco } from "../src/entrada/armazem.ts";

test("armazemDoBanco: salvar preferência repassa o pacote ao banco (sem ele, a escolha do pacote virava o papel geral)", async () => {
  const chamadas: any[] = [];
  const c: any = new Proxy({}, { get: (_t, nome) => async (...args: any[]) => { chamadas.push([nome, ...args.slice(1)]); return null; } });
  const a = armazemDoBanco((async () => []) as any, c);
  await a.salvarPreferencias("ana", { funcao: "dev" }, "loja");
  await a.salvarPreferencias("ana", { funcao: "devops" });
  assert.deepEqual(chamadas, [["salvarPreferencias", "ana", { funcao: "dev" }, "loja"], ["salvarPreferencias", "ana", { funcao: "devops" }, undefined]]);
});
