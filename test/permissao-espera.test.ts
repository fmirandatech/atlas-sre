import { test } from "node:test";
import assert from "node:assert/strict";
import { esperarDecisao, respostaDaAprovacao } from "../src/core/permissao.ts";

test("resposta: aprovada vira 'uma-vez' ou 'sempre'; negada traz o motivo; expirada nega", () => {
  assert.deepEqual(respostaDaAprovacao({ estado: "aprovada", sempre: false }), { decisao: "uma-vez" });
  assert.deepEqual(respostaDaAprovacao({ estado: "aprovada", sempre: true }), { decisao: "sempre" });
  assert.deepEqual(respostaDaAprovacao({ estado: "negada", observacao: "não agora" }), { decisao: "negar", motivo: "não agora" });
  assert.deepEqual(respostaDaAprovacao({ estado: "expirada" }), { decisao: "negar", motivo: "ninguém respondeu a tempo", expirou: true });
});

test("sem prazo por padrão, como o Claude Code no terminal; o título cai na explicação do comando", async () => {
  const { PRAZO_MS, resumoDoPedido } = await import("../src/core/permissao.ts");
  assert.equal(PRAZO_MS, Infinity);
  assert.equal(resumoDoPedido({ nome: "Bash", entrada: { command: "pnpm test", description: "roda os testes" }, titulo: null, motivo: null } as any), "quer rodar um comando: roda os testes");
  assert.equal(resumoDoPedido({ nome: "Edit", entrada: { file_path: "/p/a.ts" }, titulo: null, motivo: null } as any), "quer editar /p/a.ts");
  assert.equal(resumoDoPedido({ nome: "Bash", entrada: {}, titulo: "Claude quer rodar x", motivo: "fora da regra" } as any), "Claude quer rodar x (fora da regra)");
});

test("espera até decidir; com prazo explícito, expira; abortado, para", async () => {
  let n = 0;
  const q: any = async (sql: string) => { if (/^SELECT/.test(sql)) return [{ estado: ++n >= 3 ? "aprovada" : "pendente", sempre: true }]; return []; };
  assert.deepEqual(await esperarDecisao(q, 1, { prazoMs: 1000, intervaloMs: 1 }), { decisao: "sempre" });
  const expirou: string[] = [];
  const q2: any = async (sql: string) => { if (/^UPDATE/.test(sql)) { expirou.push(sql); return []; } return [{ estado: "pendente" }]; };
  assert.deepEqual(await esperarDecisao(q2, 2, { prazoMs: 5, intervaloMs: 1 }), { decisao: "negar", motivo: "ninguém respondeu a tempo", expirou: true });
  assert.match(expirou[0], /expirada/);
  const ac = new AbortController(); ac.abort();
  assert.equal((await esperarDecisao(q2, 3, { prazoMs: 1000, intervaloMs: 1, sinal: ac.signal })).decisao, "negar");
});

test("a decisão entra na trilha com a conta de quem respondeu, mesmo a missão rodando sem conta", async () => {
  const { pedirPermissaoAoOperador } = await import("../src/core/permissao.ts");
  const { contaAtual, semConta } = await import("../src/core/conta-atual.ts");
  const eventos: Array<{ estado: unknown; conta: string | null }> = [];
  const q: any = async (sql: string) => /^\s*INSERT/.test(sql) ? [{ id: 7 }] : /^SELECT/.test(sql) ? [{ estado: "aprovada", sempre: false, conta: "ana" }] : [];
  await semConta(() => pedirPermissaoAoOperador(q, 1, "atlas", { nome: "Bash", entrada: { command: "ls" }, titulo: null, motivo: null, caminhoBloqueado: null, sugestoes: [] } as any,
    async (_t, d) => { eventos.push({ estado: d.estado, conta: contaAtual() }); }));
  assert.deepEqual(eventos, [{ estado: "pendente", conta: null }, { estado: "aprovada", conta: "ana" }]);
});

test("o motivo genérico do harness, em inglês, não vai para o cartão; um motivo de verdade vai", async () => {
  const { resumoDoPedido } = await import("../src/core/permissao.ts");
  assert.equal(resumoDoPedido({ nome: "Bash", entrada: {}, titulo: null, motivo: "This command requires approval" } as any), "quer rodar um comando");
  assert.match(resumoDoPedido({ nome: "Bash", entrada: {}, titulo: null, motivo: "regra da equipe" } as any), /\(regra da equipe\)/);
});
