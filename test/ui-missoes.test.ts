/** Estação Missões: em andamento x recentes e busca de chamados. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { separarMissoes, filtrarRecentes, buscarChamados } from "../ui/src/missoes-logica.ts";

test("em andamento (aguardando você primeiro) e recentes (mais novas primeiro)", () => {
  const l = [{ id: "1", estado: "concluida" }, { id: "2", estado: "rodando" }, { id: "3", estado: "aguardando" }, { id: "4", estado: "falhou" }, { id: "5", estado: "fila" }];
  const s = separarMissoes(l);
  assert.deepEqual(s.andamento.map((m) => m.id), ["3", "2", "5"]);
  assert.deepEqual(s.recentes.map((m) => m.id), ["4", "1"]);
  assert.deepEqual(filtrarRecentes(s.recentes, "falhas").map((m) => m.id), ["4"]);
  assert.deepEqual(filtrarRecentes(s.recentes, "concluidas").map((m) => m.id), ["1"]);
});

test("busca de chamado por chave ou título, sem acento e sem caixa", () => {
  const cs = [{ key: "OPS-1", titulo: "Migração do Faturamento" }, { key: "DEVOPS-2", titulo: "Backup Longhorn" }];
  assert.deepEqual(buscarChamados(cs, "faturamento").map((c) => c.key), ["OPS-1"]);
  assert.deepEqual(buscarChamados(cs, "devops-2").map((c) => c.key), ["DEVOPS-2"]);
  assert.equal(buscarChamados(cs, "  ").length, 2);
});
