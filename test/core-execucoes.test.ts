/** Entrega da missão (diagnóstico, execução, parcial) e autonomia no portão. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularEntrega } from "../src/core/entrega.ts";
import { autonomiaPermiteEscrita } from "../src/core/portao.ts";
import { duracaoPorFase } from "../ui/src/progresso-logica.ts";

const ex = (entrega: string, ok = true) => ({ ferramenta: "x", entrega, alvo: "alvo", ok, mensagem: ok ? `${entrega} ok` : "deu erro", url: ok ? "http://x" : null });

test("sem escrita é diagnóstico", () => {
  const e = calcularEntrega("concluida", [], 0);
  assert.equal(e.tipo, "diagnostico");
  assert.match(e.resumo, /chamado segue aberto/);
  assert.match(calcularEntrega("concluida", [], 2).resumo, /você negou/);
});

test("execução conta o que foi feito", () => {
  const e = calcularEntrega("concluida", [ex("projeto criado no GitLab"), ex("projeto criado no GitLab"), ex("MR aberto no GitOps")], 0);
  assert.equal(e.tipo, "execucao");
  assert.equal(e.resumo, "2× projeto criado no GitLab, MR aberto no GitOps");
  assert.equal(e.itens.length, 3);
});

test("parcial quando algo falhou ou foi negado; falhou quando a missão falhou", () => {
  assert.equal(calcularEntrega("concluida", [ex("MR aberto no GitOps"), ex("paths criados no Vault", false)], 0).tipo, "parcial");
  assert.equal(calcularEntrega("concluida", [ex("MR aberto no GitOps")], 1).tipo, "parcial");
  assert.equal(calcularEntrega("falhou", [ex("MR aberto no GitOps")], 0).tipo, "falhou");
});

test("autonomia: só leitura não escreve", () => {
  assert.equal(autonomiaPermiteEscrita("leitura"), false);
  assert.equal(autonomiaPermiteEscrita(null), false);
  assert.equal(autonomiaPermiteEscrita("propoe"), true);
  assert.equal(autonomiaPermiteEscrita("executa-nao-prod"), true);
});

test("duração por fase", () => {
  const ev = (id: number, s: string, tipo: string, dados: any = {}) => ({ id, em: `2026-11-17T18:${s}Z`, tipo, agente: null, dados });
  const f = duracaoPorFase([ev(1, "00:02", "estado", { para: "rodando" }), ev(2, "00:12", "ferramenta"), ev(3, "00:13", "resultado"),
    ev(4, "00:30", "subagente", { fase: "inicio" }), ev(5, "01:30", "subagente", { fase: "fim" })], "2026-11-17T18:00:00Z", "2026-11-17T18:01:45Z");
  assert.deepEqual(f.map((x) => [x.fase, Math.round(x.ms / 1000)]), [["Na fila", 2], ["Entendendo o pedido", 10], ["Coletando evidências", 18], ["Delegando", 60], ["Escrevendo a entrega", 15]]);
});

test("ssh: tira os avisos do cliente OpenSSH e mantém o resto", async () => {
  const { limparAvisosSsh } = await import("../src/executor/main.ts");
  const t = "** WARNING: connection is not using a post-quantum key exchange algorithm.\n** This session may be vulnerable to \"store now, decrypt later\" attacks.\n** The server may need to be upgraded. See https://openssh.com/pq.html\ndu: cannot access '/x': Permission denied";
  assert.equal(limparAvisosSsh(t), "du: cannot access '/x': Permission denied");
});

test("comando no host aprovado conta como execução", () => {
  const e = calcularEntrega("concluida", [{ ferramenta: "ssh_comando", entrega: "comando no Host-Exemplo-06", alvo: "Host-Exemplo-06", ok: true, mensagem: "prune: 0B", url: null }], 0);
  assert.equal(e.tipo, "execucao");
  assert.equal(e.resumo, "comando no Host-Exemplo-06");
});
