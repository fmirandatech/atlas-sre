import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenArroba, aplicarCaminho } from "../ui/src/arroba.ts";

test("tokenArroba: @ no começo ou depois de espaço, até o cursor", () => {
  assert.deepEqual(tokenArroba("@", 1), { inicio: 0, q: "" });
  assert.deepEqual(tokenArroba("veja @~/Proj", 12), { inicio: 5, q: "~/Proj" });
  assert.deepEqual(tokenArroba("linha\n@src/a", 12), { inicio: 6, q: "src/a" });
  assert.deepEqual(tokenArroba("veja @src/app.ts e mais", 15), { inicio: 5, q: "src/app.t" });
});

test("tokenArroba: e-mail, espaço depois do @ e cursor fora não abrem", () => {
  assert.equal(tokenArroba("fale com ana@exemplo.com", 24), null);
  assert.equal(tokenArroba("@src e depois", 13), null);
  assert.equal(tokenArroba("sem arroba", 10), null);
});

test("aplicarCaminho: pasta continua aberta; arquivo ganha espaço; o resto do texto fica", () => {
  assert.deepEqual(aplicarCaminho("veja @~/Pro agora", { inicio: 5, q: "~/Pro" }, { caminho: "~/Projects/", pasta: true }),
    { texto: "veja @~/Projects/ agora", cursor: 17 });
  assert.deepEqual(aplicarCaminho("@src/a", { inicio: 0, q: "src/a" }, { caminho: "src/app.ts", pasta: false }),
    { texto: "@src/app.ts ", cursor: 12 });
});
