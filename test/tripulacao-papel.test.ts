import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerPapel } from "../src/core/agentes.ts";
import { catalogo, tripulacaoDoPapel, ORDEM_POR_PAPEL } from "../src/core/tripulacao.ts";

test("lerPapel: papeis válidos e trabalho em cópia", () => {
  const a = lerPapel("x", "---\nname: X\npapeis: [techlead, dev, astronauta]\ntrabalho: copia\n---\noi")!;
  assert.deepEqual(a.papeis, ["techlead", "dev"]);
  assert.equal(a.trabalho, "copia");
  const b = lerPapel("y", "---\nname: Y\ntrabalho: outra-coisa\npapeis: dev\n---\noi")!;
  assert.equal(b.trabalho, undefined);
  assert.deepEqual(b.papeis, ["dev"]);
});

test("catálogo: os agentes novos existem, todos têm papel, e implementador e testes trabalham em cópia sem modo livre", () => {
  const c = catalogo(mkdtempSync(join(tmpdir(), "cat-")));
  const ids = c.map((x) => x.id);
  for (const id of ["implementador", "testes", "revisor-de-arquitetura", "guardiao-de-dependencias", "relator-de-status"]) assert.ok(ids.includes(id), id);
  for (const a of c) { assert.ok(a.papeis.length, `${a.id} sem papel`); assert.notEqual(a.autonomia_max, "livre"); }
  assert.equal(c.find((x) => x.id === "implementador")!.trabalho, "copia");
  assert.equal(c.find((x) => x.id === "testes")!.trabalho, "copia");
  assert.equal(c.find((x) => x.id === "revisor-de-mr")!.trabalho, null);
});

test("tripulacaoDoPapel: a ordem do spec, só o que existe no catálogo e serve ao papel", () => {
  const c = catalogo(mkdtempSync(join(tmpdir(), "cat-")));
  assert.deepEqual(tripulacaoDoPapel("techlead", c), ["implementador", "revisor-de-mr", "testes", "documentador", "vigia-de-pipeline"]);
  assert.deepEqual(tripulacaoDoPapel("dev", c), ["implementador", "revisor-de-mr", "testes"]);
  assert.deepEqual(tripulacaoDoPapel("devops", c), ["plantao-de-alertas", "vigia-de-pipeline", "custo-de-nuvem", "auditor-de-seguranca"]);
  assert.deepEqual(tripulacaoDoPapel("arquiteto", c), ["revisor-de-arquitetura", "guardiao-de-dependencias", "documentador"]);
  assert.deepEqual(tripulacaoDoPapel("gerente", c), ["relator-de-status", "custo-de-nuvem"]);
  assert.deepEqual(tripulacaoDoPapel("outro", c), ["revisor-de-mr"]);
  assert.deepEqual(tripulacaoDoPapel("nao-existe", c), []);
  for (const [papel, ids] of Object.entries(ORDEM_POR_PAPEL)) for (const id of ids) assert.ok(c.find((x) => x.id === id)!.papeis.includes(papel), `${id} deveria servir a ${papel}`);
});

test("catálogo: todo arquivo .md é lido (YAML quebrado sumiria em silêncio)", async () => {
  const { readdirSync } = await import("node:fs");
  const arquivos = readdirSync(join(import.meta.dirname, "..", "catalogo", "agentes")).filter((x) => x.endsWith(".md"));
  assert.equal(catalogo(mkdtempSync(join(tmpdir(), "cat-"))).length, arquivos.length);
});

test("declaradosForaDosArquivos: os agentes e times do pacote que não estão em .atlas/agentes; o Atlas geral fica de fora", async () => {
  const { declaradosForaDosArquivos } = await import("../src/core/tripulacao.ts");
  const ags = [
    { id: "atlas", nome: "Atlas", tipo: "geral" }, { id: "revisor", nome: "Revisor", tipo: "papel", cargo: "Revisor" },
    { id: "cetico", nome: "Cético", tipo: "papel" }, { id: "time-x", nome: "Time X", tipo: "time", descricao: "d" },
  ] as any[];
  assert.deepEqual(declaradosForaDosArquivos(ags, ["revisor"]).map((a) => [a.id, a.tipo]), [["cetico", "papel"], ["time-x", "time"]]);
});
