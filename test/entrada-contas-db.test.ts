import { test, after } from "node:test";
import assert from "node:assert/strict";

// Só roda num banco temporário (ATLAS_TESTE_ENTRADA_DB=1); sem isso, pulado.
const pular = !process.env.ATLAS_TESTE_ENTRADA_DB;
const { q, pool } = await import("../src/db/client.ts");
const c = await import("../src/entrada/contas.ts");
after(async () => { await pool.end(); });

test("primeiro admin: cria uma vez; depois de existir conta, lança", { skip: pular }, async () => {
  await assert.rejects(c.criarPrimeiroAdmin(q, "ana", "curta"));
  await c.criarPrimeiroAdmin(q, "ana", "senha bem comprida");
  assert.equal((await c.contaPorNome(q, "ana"))?.papel, "admin");
  await assert.rejects(c.criarPrimeiroAdmin(q, "bia", "senha bem comprida"), /primeiro acesso está encerrado/);
});

test("sessão: só o hash no banco; expira; fecharSessoesDe derruba todas", { skip: pular }, async () => {
  await c.criarConta(q, { nome: "caio", senha: "senha bem comprida", papel: "operador", pacotes: ["a"] });
  const s1 = await c.abrirSessao(q, "caio", false);
  const s2 = await c.abrirSessao(q, "caio", true);
  assert.equal((await c.sessaoValida(q, s1))?.nome, "caio");
  const guardadas = await q<{ hash: Buffer }>(`SELECT hash FROM entrada.sessoes WHERE conta='caio'`);
  assert.ok(guardadas.every((g) => !g.hash.toString("utf8").includes(s1)));
  const [longa] = await q<{ dias: number }>(`SELECT round(extract(epoch FROM expira_em - criada_em)/86400) AS dias FROM entrada.sessoes WHERE conta='caio' AND longa`);
  assert.equal(Number(longa.dias), 30);
  await q(`UPDATE entrada.sessoes SET expira_em = now() - interval '1 second' WHERE conta='caio' AND NOT longa`);
  assert.equal(await c.sessaoValida(q, s1), null);
  assert.equal((await c.sessaoValida(q, s2))?.nome, "caio");
  await c.fecharSessoesDe(q, "caio");
  assert.equal(await c.sessaoValida(q, s2), null);
});

test("conta desativada não valida sessão; alterarConta troca pacotes", { skip: pular }, async () => {
  await c.criarConta(q, { nome: "dani", senha: "senha bem comprida", papel: "operador", pacotes: [] });
  const s = await c.abrirSessao(q, "dani", false);
  await c.alterarConta(q, "dani", { pacotes: ["a", "b"] });
  assert.deepEqual((await c.sessaoValida(q, s))?.pacotes, ["a", "b"]);
  await c.alterarConta(q, "dani", { ativa: false });
  assert.equal(await c.sessaoValida(q, s), null);
  await assert.rejects(c.criarConta(q, { nome: "Nome Ruim", senha: "senha bem comprida", papel: "operador", pacotes: [] }));
});

test("preferências: grava só o que veio; ler sem registro dá nada", { skip: pular }, async () => {
  await c.criarConta(q, { nome: "eva", senha: "senha bem comprida", papel: "operador", pacotes: [] });
  assert.deepEqual(await c.lerPreferencias(q, "eva"), { funcao: null, ponte: null, pacotes: {}, tema: null });
  await c.salvarPreferencias(q, "eva", { funcao: "dev" });
  await c.salvarPreferencias(q, "eva", { ponte: ["missoes"] });
  assert.deepEqual(await c.lerPreferencias(q, "eva"), { funcao: "dev", ponte: ["missoes"], pacotes: {}, tema: null });
  await c.salvarPreferencias(q, "eva", { funcao: "techlead" }, "loja");
  await c.salvarPreferencias(q, "eva", { ponte: ["ci"] }, "loja");
  assert.deepEqual(await c.lerPreferencias(q, "eva"), { funcao: "dev", ponte: ["missoes"], pacotes: { loja: { funcao: "techlead", ponte: ["ci"] } }, tema: null });
  await c.salvarPreferencias(q, "eva", { limpar: true }, "loja");
  assert.deepEqual((await c.lerPreferencias(q, "eva")).pacotes, {});
});
