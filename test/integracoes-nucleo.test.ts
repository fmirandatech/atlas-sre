import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { IntegracoesDoNucleo } from "../src/core/integracoes-nucleo.ts";

const FALSO = join(import.meta.dirname, "fixtures", "mcp-chamados-falso.ts");
// Subir o servidor de teste leva bem mais com várias suítes rodando ao mesmo tempo: prazo folgado.
const SUBIDA_FOLGADA = 30000;
const pasta = (args: string[] = []) => {
  const p = mkdtempSync(join(tmpdir(), "integ-nucleo-"));
  writeFileSync(join(p, ".mcp.json"), JSON.stringify({ mcpServers: { falso: { command: process.execPath, args: [FALSO, ...args] } } }));
  return p;
};

test("chama a ferramenta pelo servidor/ferramenta; ref desconhecido lança", async () => {
  const i = new IntegracoesDoNucleo(pasta());
  try {
    const r = await i.chamar("falso/quem_sou", {});
    assert.equal(JSON.parse(r.texto).user.account_id, "id-ana");
    await assert.rejects(i.chamar("falso/nao_existe", {}), /não tem a ferramenta falso\/nao_existe/);
    await assert.rejects(i.chamar("outro/quem_sou", {}), /não tem a ferramenta outro\/quem_sou/);
  } finally { await i.fechar(); }
});

test("depois de fechar, a próxima chamada reconecta", async () => {
  const i = new IntegracoesDoNucleo(pasta());
  try {
    await i.chamar("falso/quem_sou", {});
    await i.fechar();
    assert.equal(JSON.parse((await i.chamar("falso/quem_sou", {})).texto).user.display_name, "Ana Operadora");
  } finally { await i.fechar(); }
});

test("servidor que morreu entre duas chamadas: reconecta uma vez", async () => {
  const i = new IntegracoesDoNucleo(pasta(["--morrer-depois", "1"]), { timeoutMs: SUBIDA_FOLGADA });
  try {
    await i.chamar("falso/quem_sou", {});
    assert.equal(JSON.parse((await i.chamar("falso/quem_sou", {})).texto).user.account_id, "id-ana");
  } finally { await i.fechar(); }
});

test("leitura exige ferramenta de leitura; escrita que falha não é repetida", async () => {
  const p = pasta(["--morrer-depois", "1"]);
  const i = new IntegracoesDoNucleo(p, { timeoutMs: SUBIDA_FOLGADA });
  try {
    await assert.rejects(i.chamar("falso/comentar", { chave: "PROJ-1", corpo: "x" }, { exige: "leitura" }), /não é de leitura/);
    await i.chamar("falso/quem_sou", {});
    await assert.rejects(i.chamar("falso/comentar", { chave: "PROJ-1", corpo: "x" }, { repetir: false }), /não sei se/);
  } finally { await i.fechar(); }
});
