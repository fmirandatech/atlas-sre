import { test } from "node:test";
import assert from "node:assert/strict";
import { passosFeitos } from "../ui/src/primeiros-passos.ts";

const base = { agente_conectado: false, pacotes_de_projeto: 0, tripulacao: 0, missoes: 0, permissoes_respondidas: 0, notificacoes: false, contas: 1, admin: true, pacote: "loja" };

test("cada passo se marca pelo estado; tudo feito some", () => {
  const p = passosFeitos(base);
  assert.deepEqual(p.map((x) => x.id), ["agente", "pacote", "tripulacao", "missao", "permissao", "notificacoes", "convidar"]);
  assert.ok(p.every((x) => !x.feito));
  const t = passosFeitos({ ...base, agente_conectado: true, pacotes_de_projeto: 1, tripulacao: 2, missoes: 3, permissoes_respondidas: 1, notificacoes: true, contas: 2 });
  assert.ok(t.every((x) => x.feito));
});

test("operador não vê o passo de convidar; no pacote Atlas, a tripulação é a do projeto", () => {
  assert.equal(passosFeitos({ ...base, admin: false }).some((x) => x.id === "convidar"), false);
  assert.equal(passosFeitos({ ...base, pacote: "atlas" }).some((x) => x.id === "tripulacao"), false);
});
