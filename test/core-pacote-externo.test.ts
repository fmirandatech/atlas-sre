import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { carregarPacotes, caminhoDoPacote } from "../src/core/pacote.ts";
import { mesclar } from "../src/core/configuracao.ts";

const PASTA = join(import.meta.dirname, "fixtures", "pacote-externo");

test("carrega pacote de pasta externa", async () => {
  const [p] = await carregarPacotes([{ id: "externo", pasta: PASTA }]);
  assert.equal(p.id, "externo");
});

test("o legado usa o mesmo módulo do núcleo", async () => {
  const m = await import(pathToFileURL(join(caminhoDoPacote({ id: "externo", pasta: PASTA }), "pacote.ts")).href);
  assert.equal(m.carregarDoNucleo, carregarPacotes);
});

test("pasta configurada que não existe falha alto", async () => {
  await assert.rejects(carregarPacotes([{ id: "sumiu", pasta: "/nao/existe/cliente" }]), /\/nao\/existe\/cliente/);
});

test("forma antiga continua valendo, e a pasta aceita ~", () => {
  assert.deepEqual(mesclar({ pacotes: ["exemplo"] }, {}).pacotes, [{ id: "exemplo" }]);
  const [r] = mesclar({ pacotes: [{ id: "a", pasta: "~/Work/a" }] }, {}).pacotes;
  assert.equal(r.id, "a");
  assert.ok(r.pasta!.endsWith("/Work/a") && !r.pasta!.startsWith("~"));
  assert.deepEqual(caminhoDoPacote({ id: "x" }).split("/").slice(-2), ["packs", "x"]);
});
