import { test } from "node:test";
import assert from "node:assert/strict";
import { abasVisiveis, rotaNova } from "../ui/src/config-abas.ts";

test("Configuração: abas do núcleo sempre; as do pacote só com o recurso; Pacotes e Contas só do admin", () => {
  const sem = abasVisiveis({ recursos: [], admin: true, entrada: true }).map((a) => a.id);
  assert.deepEqual(sem, ["squads", "repositorios", "pacotes", "integracoes", "atlas", "estacoes", "contas", "terminais"]);
  const com = abasVisiveis({ recursos: ["configuracao"], admin: true, entrada: false }).map((a) => a.id);
  assert.deepEqual(com, ["ssh", "kube", "inventario", "squads", "repositorios", "pacotes", "integracoes", "atlas", "estacoes", "historico"]);
  const op = abasVisiveis({ recursos: [], admin: false, entrada: true }).map((a) => a.id);
  assert.deepEqual(op, ["squads", "repositorios", "atlas", "estacoes", "terminais"]);   // cada conta cuida dos próprios terminais
});

test("a Tripulação virou estação: o link antigo da aba leva para ela", () => {
  assert.equal(rotaNova("configuracao?aba=tripulacao"), "tripulacao");
  assert.equal(rotaNova("configuracao?aba=integracoes"), null);
  assert.equal(rotaNova("missoes"), null);
});

test("Configuração › SSH: abaixo da mesa, escolher um host rola até o detalhe; abrir um grupo não", async () => {
  const { rolarAoDetalhe } = await import("../ui/src/config-abas.ts");
  assert.equal(rolarAoDetalhe("host", 390), true);
  assert.equal(rolarAoDetalhe("novoHost", 820), true);
  assert.equal(rolarAoDetalhe("novoGrupo", 1023), true);
  // O toque no grupo também abre e fecha a lista dele: rolar tiraria a lista da vista.
  assert.equal(rolarAoDetalhe("grupo", 390), false);
  // Da mesa em diante, árvore e detalhe ficam lado a lado.
  assert.equal(rolarAoDetalhe("host", 1200), false);
  assert.equal(rolarAoDetalhe(null, 390), false);
});
