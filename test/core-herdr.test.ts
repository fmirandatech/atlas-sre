/** Herdr: em que espaço a aba da missão nasce. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { espacoDaPasta } from "../src/core/herdr.ts";
test("herdr: espaço da pasta da missão (o mais específico, só desta máquina)", () => {
  const es = [
    { id: "a", name: "cliente-a", folder: "/home/f/Work/cliente-a", machine: null },
    { id: "b", name: "lab", folder: "/home/f/Work", machine: null },
    { id: "c", name: "remoto", folder: "/home/f/Work/cliente-a/atlas", machine: "sm1" },
  ];
  assert.equal(espacoDaPasta(es, "/home/f/Work/cliente-a/atlas")?.id, "a");
  assert.equal(espacoDaPasta(es, "/home/f/Work/outro")?.id, "b");
  assert.equal(espacoDaPasta(es, "/tmp"), null);
  assert.equal(espacoDaPasta(es, "/home/f/Work/cliente-a-2")?.id, "b");
});

test("herdr: espaço que aponta para a pasta pessoal inteira não conta (largo demais)", () => {
  const es = [
    { id: "h", name: "lab-network", folder: "/home/f", machine: null },
    { id: "a", name: "cliente-a", folder: "/home/f/Work/cliente-a", machine: null },
  ];
  assert.equal(espacoDaPasta(es, "/home/f/Work/casa", "/home/f"), null);
  assert.equal(espacoDaPasta(es, "/home/f/Work/cliente-a/x", "/home/f")?.id, "a");
  assert.equal(espacoDaPasta(es, "/home/f", "/home/f"), null);
});
