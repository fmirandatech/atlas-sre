import { test } from "node:test";
import assert from "node:assert/strict";
import { ponteEfetiva, paineisDoRepositorio, PADRAO, PAPEIS, PAINEIS } from "../ui/src/paineis.ts";

test("papéis e padrões: todo painel do padrão existe no catálogo", () => {
  assert.deepEqual(PAPEIS.map((p) => p.id), ["devops", "dev", "techlead", "arquiteto", "gerente", "outro"]);
  for (const [papel, l] of Object.entries(PADRAO)) for (const id of l) assert.ok(PAINEIS.some((p) => p.id === id), `${papel}: ${id}`);
});

test("ponteEfetiva: padrão do papel, só o que tem fonte; lista salva vence; id desconhecido some", () => {
  const disp = new Set(["missoes", "transmissao", "esteira"]);
  assert.deepEqual(ponteEfetiva("dev", null, disp), ["primeiros-passos", "aguardando", "iniciativas", "entregas", "missoes", "transmissao"]);
  assert.deepEqual(ponteEfetiva("devops", null, disp), ["primeiros-passos", "aguardando", "iniciativas", "esteira", "missoes", "transmissao"]);
  assert.deepEqual(ponteEfetiva("dev", ["transmissao", "nao-existe", "frota", "missoes"], disp), ["transmissao", "missoes"]);
  assert.deepEqual(ponteEfetiva(null, null, disp), ponteEfetiva("outro", null, disp));
});

test("painéis do repositório (9B): no catálogo, no padrão do dev e só com repositório reconhecido", () => {
  for (const id of ["prs-revisar", "prs-meus", "ci", "sprint"]) assert.ok(PAINEIS.some((p) => p.id === id && !p.sempre), id);
  assert.deepEqual(PADRAO.dev, ["primeiros-passos", "aguardando", "iniciativas", "entregas", "prs-revisar", "prs-meus", "ci", "sprint", "missoes", "transmissao"]);
  assert.ok(PADRAO.techlead.includes("entregas"));
  assert.ok(PADRAO.techlead.includes("prs-revisar"));
  assert.ok(PADRAO.arquiteto.includes("prs-revisar"));
  const comRepo = new Set(["missoes", "transmissao", ...paineisDoRepositorio({ provedor: "github", url: "https://github.com/a/b" })]);
  assert.deepEqual(ponteEfetiva("dev", null, comRepo), PADRAO.dev);
  assert.deepEqual(paineisDoRepositorio(null), []);
  assert.deepEqual(paineisDoRepositorio(undefined), []);
});

test("9C reduzida: carga e PRs parados no catálogo e no padrão do tech lead", () => {
  assert.ok(PAINEIS.some((p) => p.id === "carga" && p.sempre));
  assert.ok(PAINEIS.some((p) => p.id === "prs-parados" && !p.sempre));
  assert.ok(paineisDoRepositorio({ provedor: "gitlab", url: "u" }).includes("prs-parados"));
  assert.deepEqual(PADRAO.techlead, ["primeiros-passos", "aguardando", "iniciativas", "entregas", "carga", "prs-parados", "prs-revisar", "ci", "missoes", "transmissao"]);
});

test("larguras: painéis de meia largura seguidos dividem a linha; sozinho ocupa a linha inteira", async () => {
  const { larguras } = await import("../ui/src/paineis.ts");
  const meia = new Set(["missoes", "alertas", "comunicacoes", "carga", "ci"]);
  assert.deepEqual(larguras(["aguardando", "alertas", "frota", "missoes", "comunicacoes", "transmissao"], meia),
    { alertas: "c12", missoes: "c6", comunicacoes: "c6" });
  assert.deepEqual(larguras(["missoes", "alertas", "comunicacoes"], meia), { missoes: "c4", alertas: "c4", comunicacoes: "c4" });
  assert.deepEqual(larguras(["carga", "ci", "missoes", "alertas"], meia), { carga: "c6", ci: "c6", missoes: "c6", alertas: "c6" });
  assert.deepEqual(larguras(["carga", "ci", "missoes", "alertas", "comunicacoes"], meia), { carga: "c6", ci: "c6", missoes: "c4", alertas: "c4", comunicacoes: "c4" });
});

test("largurasVisiveis: painel vazio não conta como vizinho", async () => {
  const { largurasVisiveis } = await import("../ui/src/paineis.ts");
  const meia = new Set(["carga", "ci", "missoes"]);
  assert.deepEqual(largurasVisiveis(["entregas", "carga", "ci", "frota"], meia, new Set()), { carga: "c6", ci: "c6" });
  assert.deepEqual(largurasVisiveis(["entregas", "carga", "ci", "frota"], meia, new Set(["carga"])), { ci: "c12" });
  assert.deepEqual(largurasVisiveis(["carga", "entregas", "ci"], meia, new Set(["entregas"])), { carga: "c6", ci: "c6" });
});

test("larguras por faixa: tel uma coluna, tab em pares, mesa e larga em até 3, ultra em até 4", async () => {
  const { larguras, largurasVisiveis } = await import("../ui/src/paineis.ts");
  const meia = new Set(["a", "b", "c", "d", "e", "f", "g", "h"]);
  // tel: todo painel de meia largura ocupa a linha inteira.
  assert.deepEqual(larguras(["a", "b", "c"], meia, "tel"), { a: "c12", b: "c12", c: "c12" });
  // tab: pares de meia largura; a sobra fica sozinha na linha inteira, no começo.
  assert.deepEqual(larguras(["a", "b"], meia, "tab"), { a: "c6", b: "c6" });
  assert.deepEqual(larguras(["a", "b", "c"], meia, "tab"), { a: "c12", b: "c6", c: "c6" });
  assert.deepEqual(larguras(["a", "b", "c", "d"], meia, "tab"), { a: "c6", b: "c6", c: "c6", d: "c6" });
  assert.deepEqual(larguras(["a", "x", "b"], meia, "tab"), { a: "c12", b: "c12" });
  // mesa e larga: o mesmo de sempre (sem faixa também).
  for (const f of ["mesa", "larga", undefined] as const) {
    assert.deepEqual(larguras(["a", "b", "c", "d"], meia, f), { a: "c6", b: "c6", c: "c6", d: "c6" });
    assert.deepEqual(larguras(["a", "b", "c", "d", "e"], meia, f), { a: "c6", b: "c6", c: "c4", d: "c4", e: "c4" });
  }
  // ultra: uma coluna a mais (até 4 lado a lado, c3 é um quarto da linha).
  assert.deepEqual(larguras(["a", "b", "c", "d"], meia, "ultra"), { a: "c3", b: "c3", c: "c3", d: "c3" });
  assert.deepEqual(larguras(["a", "b", "c", "d", "e"], meia, "ultra"), { a: "c6", b: "c6", c: "c4", d: "c4", e: "c4" });
  assert.deepEqual(larguras(["a", "b", "c", "d", "e", "f", "g"], meia, "ultra"), { a: "c4", b: "c4", c: "c4", d: "c3", e: "c3", f: "c3", g: "c3" });
  assert.deepEqual(larguras(["a", "b", "c"], meia, "ultra"), { a: "c4", b: "c4", c: "c4" });
  // ultra: os painéis de largura inteira também entram nas colunas, para nada esticar pela tela toda.
  assert.deepEqual(larguras(["x", "a", "b", "y"], meia, "ultra"), { x: "c3", a: "c3", b: "c3", y: "c3" });
  assert.deepEqual(larguras(["x", "a"], meia, "mesa"), { a: "c12" }, "na mesa o painel inteiro continua de fora");
  // largurasVisiveis repassa a faixa.
  assert.deepEqual(largurasVisiveis(["a", "b", "c"], meia, new Set(["b"]), "tab"), { a: "c6", c: "c6" });
  assert.deepEqual(largurasVisiveis(["a", "b", "c"], meia, new Set(), "tel"), { a: "c12", b: "c12", c: "c12" });
});
