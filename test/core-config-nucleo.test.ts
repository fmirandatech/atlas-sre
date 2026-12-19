/** Configuração do núcleo: formulário do Atlas e agenda das estações (validação). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { validarAtlas } from "../src/core/config-nucleo.ts";
import { validarAgenda } from "../src/core/estacoes.ts";

const base = { operador: "Maria", motores: { padrao: "claude", claude: { perfis: { rapido: "haiku", forte: "sonnet", maximo: "opus" } }, proprio: { perfis: {} } }, missoes: { simultaneas: 2, teto_usd: 3, max_turnos: 60 } };

test("Atlas: formulário válido vira as três seções do yaml", () => {
  const v = validarAtlas(base);
  assert.equal(v.operador, "Maria");
  assert.deepEqual(v.missoes, { simultaneas: 2, teto_usd: 3, max_turnos: 60 });
});

test("Atlas: recusa o que quebraria o yaml ou o core", () => {
  const ruim = (o: any) => assert.throws(() => validarAtlas({ ...base, ...o }));
  ruim({ operador: "Fe\nlipe" });
  ruim({ operador: "a | b" });
  ruim({ motores: { ...base.motores, padrao: "gpt" } });
  ruim({ motores: { ...base.motores, padrao: "proprio" } });                          // próprio sem modelo
  ruim({ motores: { ...base.motores, claude: { perfis: { rapido: "haiku", forte: "", maximo: "opus" } } } });
  ruim({ motores: { ...base.motores, claude: { perfis: { rapido: "haiku; rm", forte: "sonnet", maximo: "opus" } } } });
  ruim({ missoes: { ...base.missoes, simultaneas: 0 } });
  ruim({ missoes: { ...base.missoes, teto_usd: 500 } });
});

test("agenda: aceita o que o systemd entende, recusa o resto", async () => {
  assert.deepEqual(await validarAgenda(["*:0/30"]), ["*:0/30"]);
  assert.deepEqual(await validarAgenda(["Mon..Fri 07:50", "Mon..Fri 13:30"]), ["Mon..Fri 07:50", "Mon..Fri 13:30"]);
  await assert.rejects(validarAgenda(["toda hora"]));
  await assert.rejects(validarAgenda(["*:0/15\nExecStart=/bin/sh"]));
  await assert.rejects(validarAgenda([]));
});
