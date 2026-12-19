/** Progresso da missão: passos, raias, fase, rótulos e o caso da missão 12 (subagente pendente). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { montarPassos, montarRaias, faseAtual, rotuloFerramenta, subagentesPendentes, duracao } from "../ui/src/progresso-logica.ts";
import { deveEmitir } from "../src/core/atividade.ts";

const ev = (id: number, s: string, tipo: string, agente: string | null, dados: any) => ({ id, em: `2026-11-17T18:${s}Z`, tipo, agente, dados });

// Eventos reais da missão 12 (resumidos): o líder lançou o histórico em segundo plano e encerrou.
const m12 = [
  ev(1, "18:27", "estado", null, { para: "rodando" }),
  ev(2, "18:41", "ferramenta", "time-triagem", { nome: "jira_chamado", entrada: { key: "EXEMPLO-123" } }),
  ev(3, "18:41", "ferramenta", "time-triagem", { nome: "historico", entrada: { hostname: "host-exemplo" } }),
  ev(4, "18:42", "resultado", "time-triagem", { erro: false }),
  ev(5, "18:42", "resultado", "time-triagem", { erro: false }),
  ev(6, "19:34", "subagente", "time-triagem", { fase: "inicio", nome: "historico", tarefa: "precedentes" }),
  ev(7, "19:34", "subagente", "time-triagem", { fase: "fim", nome: "historico", resumo: "Async agent launched successfully." }),
  ev(8, "19:38", "ferramenta", "historico", { nome: "mcp__atlassian__jira_search", entrada: {} }),
  ev(9, "19:38", "resultado", "historico", { erro: false }),
  ev(10, "19:39", "ferramenta", "historico", { nome: "mcp__obsidian__obsidian_search_vault", entrada: {} }),
];

test("pareia ferramenta e resultado por agente, inclusive em paralelo", () => {
  const p = montarPassos(m12);
  assert.equal(p.length, 4);
  assert.ok(p[0].fim && p[1].fim);
  assert.equal(p[2].agente, "historico");
  assert.ok(p[2].fim);
  assert.equal(p[3].fim, null);
});

test("missão 12: o histórico ficou pendente (lançado em segundo plano)", () => {
  assert.deepEqual(subagentesPendentes(m12), ["historico"]);
  const r = montarRaias(m12, montarPassos(m12));
  assert.equal(r[0].passos, 2);
  assert.equal(r[0].atual, "pesquisando no Obsidian");
});

test("depois de continuar, o pendente da rodada anterior não conta", () => {
  const depois = [...m12, ev(20, "33:46", "intervencao", "operador", { texto: "continue" }), ev(21, "34:54", "subagente", "time-triagem", { fase: "inicio", nome: "cetico" }), ev(22, "36:28", "subagente", "time-triagem", { fase: "fim", nome: "cetico", resumo: "relatório" })];
  assert.deepEqual(subagentesPendentes(depois), []);
});

test("fase atual", () => {
  assert.equal(faseAtual([], "fila"), 0);
  assert.equal(faseAtual([ev(1, "00:01", "texto", null, {})], "rodando"), 1);
  assert.equal(faseAtual(m12.slice(0, 5), "rodando"), 2);
  assert.equal(faseAtual(m12, "rodando"), 3);
  assert.equal(faseAtual(m12.slice(0, 5), "rodando", true), 4);
  assert.equal(faseAtual(m12, "concluida"), 5);
});

test("rótulos amigáveis", () => {
  assert.equal(rotuloFerramenta("jira_chamado", { key: "OPS-1" }), "lendo o chamado OPS-1");
  assert.equal(rotuloFerramenta("mcp__atlas__inventario", { busca: "gitlab" }), "consultando o inventário: gitlab");
  assert.equal(rotuloFerramenta("mcp__obsidian__obsidian_read_note"), "pesquisando no Obsidian");
  assert.equal(rotuloFerramenta("algo_novo"), "usando algo novo");
});

test("duração legível e limite de sinais", () => {
  assert.equal(duracao(42_000), "42 s");
  assert.equal(duracao(76_000), "1 min 16 s");
  assert.equal(duracao(3_780_000), "1 h 3 min");
  assert.ok(deveEmitir(undefined, "pensando|", 0));
  assert.ok(!deveEmitir({ chave: "pensando|", t: 0 }, "pensando|", 500));
  assert.ok(deveEmitir({ chave: "pensando|", t: 0 }, "ferramenta|x", 500));
  assert.ok(deveEmitir({ chave: "pensando|", t: 0 }, "pensando|", 1200));
});

// ---- balão de diálogo ----
import { limparFala, trechoDoBalao, falaAtual, passoDaDigitacao, ehRelatorio } from "../ui/src/progresso-logica.ts";
import { falar, ouvirAtividade } from "../src/core/atividade.ts";

test("limparFala tira markdown, tabela e links", () => {
  assert.equal(limparFala("## Achado\n**Causa:** o `pod` caiu\n| a | b |\n|---|---|\n- veja [[OPS-1]] e [doc](http://x)"),
    "Achado Causa: o pod caiu a b veja OPS-1 e doc");
});

test("trechoDoBalao: curto passa inteiro; longo corta no começo de frase com reticências", () => {
  assert.deepEqual(trechoDoBalao("Vou verificar o cluster."), { texto: "Vou verificar o cluster.", relatorio: false });
  const longo = "Primeira frase bem comprida sobre o contexto do alerta. ".repeat(4) + "Agora vou medir as réplicas no Prometheus.";
  const r = trechoDoBalao(longo, 120);
  assert.ok(r.texto.startsWith("…"));
  assert.ok(r.texto.endsWith("Agora vou medir as réplicas no Prometheus."));
  assert.ok(r.texto.length <= 121);
});

test("trechoDoBalao: relatório ganha o prefixo de entrega", () => {
  assert.ok(ehRelatorio("## Diagnóstico\ntexto"));
  const r = trechoDoBalao("## Diagnóstico\nO deployment está com 0 réplicas.");
  assert.equal(r.relatorio, true);
  assert.ok(r.texto.startsWith("Estou escrevendo a entrega: "));
});

test("falaAtual: ao vivo vence a gravada mais antiga; gravada da mesma fala mantém a chave", () => {
  const agora = Date.parse("2026-11-18T15:00:10Z");
  const viva = { agente: null, fase: "falando", em: "2026-11-18T15:00:05Z", bloco: 3, texto: "Vou verificar os dados atuais" };
  const velha = { id: 1, em: "2026-11-18T14:59:00Z", tipo: "texto", agente: null, dados: { texto: "Fala antiga." } };
  assert.deepEqual(falaAtual([viva], [velha], agora), { chave: "vivo--3", agente: null, texto: viva.texto, aoVivo: true });
  const completa = { id: 2, em: "2026-11-18T15:00:07Z", tipo: "texto", agente: null, dados: { texto: "Vou verificar os dados atuais do cluster." } };
  assert.deepEqual(falaAtual([viva], [velha, completa], agora), { chave: "vivo--3", agente: null, texto: completa.dados.texto, aoVivo: false });
  // fala ao vivo velha (mais de 20 s) não conta; sem nada, ninguém fala
  assert.equal(falaAtual([viva], [], agora + 60000), null);
  assert.equal(falaAtual([], [velha], agora)?.chave, "ev-1");
});

test("passoDaDigitacao: ritmo base, aceleração quando atrasado, espera quadro curto", () => {
  assert.equal(passoDaDigitacao(0, 10, 10), 0);          // 45/s em 10 ms ainda não dá uma letra
  assert.equal(passoDaDigitacao(0, 10, 100), 4);
  assert.equal(passoDaDigitacao(0, 300, 100), 18);       // atrasado: 4x
  assert.equal(passoDaDigitacao(9, 10, 1000), 1);        // nunca passa do alvo
  assert.equal(passoDaDigitacao(10, 10, 1000), 0);
});

test("falar: no máximo um sinal a cada 250 ms por agente; fala nova sai na hora", () => {
  const recebidos: any[] = [];
  const parar = ouvirAtividade((a) => { if (a.missao_id === 9901) recebidos.push(a); });
  const t = 1_000_000;
  assert.equal(falar(9901, null, 1, "Vou", t), true);
  assert.equal(falar(9901, null, 1, "Vou ver", t + 100), false);
  assert.equal(falar(9901, null, 1, "Vou ver o", t + 300), true);
  assert.equal(falar(9901, null, 2, "Outra", t + 310), true);
  assert.equal(falar(9901, "telemetria", 3, "Medindo", t + 310), true);
  parar();
  assert.deepEqual(recebidos.map((a) => [a.agente, a.bloco, a.texto, a.fase]),
    [[null, 1, "Vou", "falando"], [null, 1, "Vou ver o", "falando"], [null, 2, "Outra", "falando"], ["telemetria", 3, "Medindo", "falando"]]);
});

test("conversa depois da entrega: pergunta, última resposta do líder e sem a nota da tela", async () => {
  const { conversaDepoisDaEntrega, NOTA_FOLLOWUP } = await import("../ui/src/progresso-logica.ts");
  const nota = "\n\n(Responda o que pedi. No fim, entregue de novo as seções do follow-up completas, começando por \"## Próximo passo\", já com o que mudou.)";
  const c = conversaDepoisDaEntrega([
    { id: 1, tipo: "texto", agente: "atlas", dados: { texto: "## Próximo passo\nencaminhar" } },
    { id: 2, tipo: "intervencao", agente: "operador", dados: { texto: "o Carlos já recusou?" + nota } },
    { id: 3, tipo: "texto", agente: "historico", dados: { texto: "fala do subagente" } },
    { id: 4, tipo: "texto", agente: "atlas", dados: { texto: "Vou olhar os comentários." } },
    { id: 5, tipo: "texto", agente: "atlas", dados: { texto: "Não recusou: ele disse que encaminharia.\n\n## Próximo passo\nencaminhar" } },
  ], "atlas");
  assert.equal(c.length, 1);
  assert.equal(c[0].voce, "o Carlos já recusou?");
  assert.equal(c[0].atlas, "Não recusou: ele disse que encaminharia.");
  assert.ok(NOTA_FOLLOWUP.test(nota));
});
