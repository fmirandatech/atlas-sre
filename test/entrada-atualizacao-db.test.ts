/** What the entrada keeps about versions. Only on a temporary database (ATLAS_TESTE_ENTRADA_DB=1); otherwise skipped. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const skip = !process.env.ATLAS_TESTE_ENTRADA_DB;
const { q, pool } = await import("../src/db/client.ts");
const { guardaDoBanco } = await import("../src/entrada/atualizacao.ts");
const { criarConta } = await import("../src/entrada/contas.ts");
after(async () => { await pool.end(); });

test("starts on, keeps each change apart, and postpones per account", { skip }, async () => {
  const sql = readFileSync(new URL("../src/db/entrada.sql", import.meta.url), "utf8");
  await q(sql); await q(sql);
  const g = guardaDoBanco(q);
  assert.deepEqual(await g.ler(), { ligada: true, canal: null, verificado_em: null, tentado_em: null, erro: null, releases: [] });
  const releases = [{ versao: "0.2.0", publicada_em: "2027-01-10T00:00:00.000Z", texto: "novo 'com aspas'" }];
  await g.gravar({ releases, verificado_em: "2027-01-10T12:00:00.000Z", erro: "x" });
  await g.gravar({ canal: "beta" });
  await g.gravar({ ligada: false, erro: null });
  assert.deepEqual(await g.ler(), { ligada: false, canal: "beta", verificado_em: "2027-01-10T12:00:00.000Z", tentado_em: null, erro: null, releases });
  await q(sql);
  assert.equal((await g.ler()).ligada, false);

  await criarConta(q, { nome: "lia", senha: "senha bem comprida", papel: "admin", pacotes: [] });
  assert.equal(await g.adiada("lia"), null);
  await g.adiar("lia", "0.2.0", "2027-01-11T00:00:00.000Z");
  await g.adiar("lia", "0.3.0", "2027-01-12T00:00:00.000Z");
  assert.deepEqual(await g.adiada("lia"), { versao: "0.3.0", ate: "2027-01-12T00:00:00.000Z" });
});
