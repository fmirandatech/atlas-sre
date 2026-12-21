import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { rotear } from "../src/entrada/rotear.ts";
import { confere } from "../src/entrada/segredo.ts";
import { validarRegistro } from "../src/registro.ts";

const pasta = mkdtempSync(join(tmpdir(), "rotear-"));
const reg = (id: string, n: number) => ({ id, nome: id, pasta, banco: `atlas_${id}`, porta_core: n + 1, porta_web: n, atras_da_entrada: true });
const regs = [reg("a", 9100), reg("b", 9200)];
const soA = { nome: "ana", papel: "operador" as const, pacotes: ["a"], ativa: true };
const admin = { nome: "adm", papel: "admin" as const, pacotes: [], ativa: true };

test("rotear: core, web e a raiz do pacote", () => {
  assert.deepEqual(rotear("/a/core/missoes?x=1", soA, regs), { tipo: "core", pacote: regs[0], caminho: "/missoes?x=1" });
  assert.deepEqual(rotear("/a/api/x", soA, regs), { tipo: "web", pacote: regs[0], caminho: "/api/x" });
  assert.deepEqual(rotear("/a/", soA, regs), { tipo: "web", pacote: regs[0], caminho: "/" });
  assert.deepEqual(rotear("/a/core", soA, regs), { tipo: "core", pacote: regs[0], caminho: "/" });
  assert.deepEqual(rotear("/a", soA, regs), { tipo: "redirecionar", caminho: "/a/" });
  assert.deepEqual(rotear("/entrada/eu", soA, regs), { tipo: "entrada", caminho: "/entrada/eu" });
});

test("rotear: pacote fora da conta ou inexistente dá null; o admin vê todos", () => {
  assert.equal(rotear("/b/", soA, regs), null);
  assert.equal(rotear("/zz/", soA, regs), null);
  assert.equal(rotear("/b/api/x", admin, regs)?.tipo, "web");
});

test("rotear: caminho hostil dá null", () => {
  for (const c of ["/%2e%2e/b/", "/a/../b/", "/a/%2e%2e/b/", "//b/", "/A/", "/a.b/", "/a/x%00", "/a\\..\\b/", "/a/%2fb", "/a/%5c..", "/%61/"])
    assert.equal(rotear(c, soA, regs), null, c);
});

test("registro: id reservado é recusado; atras_da_entrada é lido", () => {
  for (const id of ["entrada", "login", "sair", "api", "static", "assets"])
    assert.throws(() => validarRegistro({ pacotes: [{ id, pasta, banco: "atlas_x", porta_core: 9001, porta_web: 9000 }] }), /reservado/);
  const [p] = validarRegistro({ pacotes: [{ id: "c", pasta, banco: "atlas_c", porta_core: 9001, porta_web: 9000, atras_da_entrada: true }] });
  assert.equal(p.atras_da_entrada, true);
  const [q] = validarRegistro({ pacotes: [{ id: "c", pasta, banco: "atlas_c", porta_core: 9001, porta_web: 9000 }] });
  assert.equal(q.atras_da_entrada ?? false, false);
});

test("confere: segredo errado, ausente ou de outro tamanho dá false sem lançar", () => {
  const s = "ab".repeat(32);
  assert.equal(confere(s, s), true);
  assert.equal(confere(undefined, s), false);
  assert.equal(confere("", s), false);
  assert.equal(confere("ab", s), false);
  assert.equal(confere("cd".repeat(32), s), false);
});

test("rotear: as rotas internas do core não são do navegador, nem do admin", () => {
  for (const c of ["/a/core/interno", "/a/core/interno/pedidos", "/a/core/interno/pedidos?x=1"]) assert.equal(rotear(c, admin, regs), null, c);
  assert.equal(rotear("/a/core/internos", admin, regs)?.tipo, "core");
});
