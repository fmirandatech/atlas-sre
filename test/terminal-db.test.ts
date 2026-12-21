/** Só roda num banco temporário (ATLAS_TESTE_DB=1); sem isso, pulado. */
import { test, after } from "node:test";
import assert from "node:assert/strict";

const pular = !process.env.ATLAS_TESTE_DB;
process.env.ATLAS_MISSOES_SIMULTANEAS = "0";
const { q, pool } = await import("../src/db/client.ts");
after(async () => { await pool.end(); });

const cartao = { tipo: "abrir" as const, pacote: "loja", pacote_nome: "Loja", agente: "atlas", agente_nome: "Atlas", modo: "propoe", modo_nome: "pergunta", pedido: "faça o relatório", terminal: "notebook" };
async function montar() {
  const { migrate } = await import("../src/db/migrate.ts"); await migrate(); await migrate();
  const pb = await import("../src/core/pedidos-banco.ts");
  const { criarMissao } = await import("../src/core/missoes.ts");
  const mensagens: any[] = [];
  const d = { agentes: () => [{ id: "atlas", nome: "Atlas" }], criarMissao, mandarMensagem: async (id: number, t: string) => { mensagens.push([id, t]); return true; } };
  return { pb, d, mensagens };
}
const decidir = (id: number, estado: string, conta = "bia") => q(`UPDATE atlas.aprovacoes SET estado=$2, conta=$3, decidida_em=now() WHERE id=$1`, [id, estado, conta]);

test("abrir: o cartão espera sem missão; aprovado, abre uma missão só, mesmo concluindo duas vezes, com a trilha de onde veio", { skip: pular }, async () => {
  const { pb, d } = await montar();
  const p = await pb.criarPedido(q, { tipo: "abrir", conta: "ana", terminal: "notebook", missao: null, resumo: "Abrir?", cartao });
  const [a] = await q<any>(`SELECT missao_id, estado, categoria, pedido FROM atlas.aprovacoes WHERE id=$1`, [p.aprovacao]);
  assert.deepEqual([a.missao_id, a.estado, a.categoria, a.pedido.pedido], [null, "pendente", "missao-em-pacote", "faça o relatório"]);
  // um reinício do core no meio não expira este cartão
  const { recuperarAoIniciar } = await import("../src/core/missoes.ts");
  await recuperarAoIniciar();
  assert.equal((await q<any>(`SELECT estado FROM atlas.aprovacoes WHERE id=$1`, [p.aprovacao]))[0].estado, "pendente");
  await decidir(p.aprovacao, "aprovada");
  await Promise.all([pb.concluirPedido(q, d, p.aprovacao), pb.concluirPedido(q, d, p.aprovacao)]);
  await pb.retomarPedidos(q, d);
  const lido = await pb.lerPedido(q, p.id, "ana");
  assert.equal(lido?.estado, "aberta");
  assert.equal(await pb.lerPedido(q, p.id, "bia"), null);
  const ms = await q<any>(`SELECT id, origem, autonomia, pedido FROM atlas.missoes WHERE pedido_chave=$1`, [`terminal:${p.id}`]);
  assert.equal(ms.length, 1); assert.deepEqual([ms[0].origem, ms[0].pedido], ["terminal", "faça o relatório"]);
  const evs = await q<any>(`SELECT conta, dados FROM atlas.eventos WHERE missao_id=$1 AND tipo='pedido'`, [ms[0].id]);
  assert.equal(evs.length, 1); assert.equal(evs[0].conta, "bia"); assert.equal(evs[0].dados.origem.terminal, "notebook");
  assert.equal((await q<any>(`SELECT conta_aprovou FROM atlas.pedidos WHERE id=$1`, [p.id]))[0].conta_aprovou, "bia");
});

test("o mesmo pedido repetido enquanto o cartão espera não cria outro cartão", { skip: pular }, async () => {
  const { pb } = await montar();
  const c = { ...cartao, pedido: `repetido ${Date.now()}` };
  const a = await pb.criarPedido(q, { tipo: "abrir", conta: "ana", terminal: "notebook", missao: null, resumo: "Abrir?", cartao: c });
  const b = await pb.criarPedido(q, { tipo: "abrir", conta: "ana", terminal: "notebook", missao: null, resumo: "Abrir?", cartao: c });
  assert.deepEqual(b, a);
  const outraConta = await pb.criarPedido(q, { tipo: "abrir", conta: "bia", terminal: "notebook", missao: null, resumo: "Abrir?", cartao: { ...c, conta: "bia" } });
  assert.notEqual(outraConta.id, a.id);
});

test("decidido com o core fora: a partida conclui; negado não abre; sem resposta em 24 horas expira", { skip: pular }, async () => {
  const { pb, d } = await montar();
  const um = (texto: string) => pb.criarPedido(q, { tipo: "abrir", conta: "ana", terminal: "notebook", missao: null, resumo: "Abrir?", cartao: { ...cartao, pedido: `${texto} ${Date.now()}` } });
  const a = await um("aprovado"), n = await um("negado"), v = await um("vencido");
  await decidir(a.aprovacao, "aprovada"); await decidir(n.aprovacao, "negada");
  await q(`UPDATE atlas.aprovacoes SET pedida_em = now() - interval '25 hours' WHERE id=$1`, [v.aprovacao]);
  await pb.retomarPedidos(q, d); await pb.expirarPedidos(q, d);
  assert.deepEqual([(await pb.lerPedido(q, a.id, "ana"))?.estado, (await pb.lerPedido(q, n.id, "ana"))?.estado, (await pb.lerPedido(q, v.id, "ana"))?.estado], ["aberta", "negada", "expirada"]);
  assert.equal((await q(`SELECT 1 FROM atlas.missoes WHERE pedido_chave=$1`, [`terminal:${n.id}`])).length, 0);
});

test("mensagem: entregue com a conta de quem aprovou; se a missão passou para livre, não entrega", { skip: pular }, async () => {
  const { pb, d, mensagens } = await montar();
  const { criarMissao } = await import("../src/core/missoes.ts");
  const alvo = Number(await criarMissao({ pedido: "alvo", agente: "atlas", autonomia: "propoe" }));
  const m = await pb.criarPedido(q, { tipo: "mensagem", conta: "ana", terminal: "notebook", missao: alvo, resumo: "Mandar?", cartao: { ...cartao, tipo: "mensagem", missao: alvo, pedido: "siga pelo frete" } });
  assert.equal((await q(`SELECT 1 FROM atlas.eventos WHERE missao_id=$1 AND tipo='aprovacao' AND dados->>'estado'='pendente'`, [alvo])).length, 1);
  await decidir(m.aprovacao, "aprovada");
  await Promise.all([pb.concluirPedido(q, d, m.aprovacao), pb.concluirPedido(q, d, m.aprovacao), pb.concluirPedido(q, d, m.aprovacao)]);
  assert.deepEqual(mensagens, [[alvo, "siga pelo frete"]]);   // uma vez só, mesmo concluindo ao mesmo tempo
  const l = await pb.criarPedido(q, { tipo: "mensagem", conta: "ana", terminal: "notebook", missao: alvo, resumo: "Mandar?", cartao: { ...cartao, tipo: "mensagem", missao: alvo, pedido: "outra" } });
  await q(`UPDATE atlas.missoes SET autonomia='livre' WHERE id=$1`, [alvo]);
  await decidir(l.aprovacao, "aprovada"); await pb.concluirPedido(q, d, l.aprovacao);
  assert.equal(mensagens.length, 1);
  assert.match((await pb.lerPedido(q, l.id, "ana"))!.motivo!, /livre/);
  // missão interrompida: o cartão expira junto, e o pedido não fica pendente para sempre
  const o = await pb.criarPedido(q, { tipo: "mensagem", conta: "ana", terminal: "notebook", missao: alvo, resumo: "Mandar?", cartao: { ...cartao, tipo: "mensagem", missao: alvo, pedido: "mais uma" } });
  await q(`UPDATE atlas.aprovacoes SET estado='expirada', decidida_em=now() WHERE id=$1`, [o.aprovacao]);
  await pb.expirarPedidos(q, d);
  assert.equal((await pb.lerPedido(q, o.id, "ana"))?.estado, "expirada");
  // a decisão sobre o cartão entra na trilha do terminal
  const tr = await q<any>(`SELECT conta, ferramenta, resumo FROM atlas.trilha_terminal WHERE ferramenta='decisão' AND resumo LIKE $1`, [`pedido ${m.id}:%`]);
  assert.deepEqual(tr.map((x) => [x.conta, x.resumo]), [["bia", `pedido ${m.id}: entregue, missão ${alvo}`]]);
});

test("retomada de uma mensagem que ficou pela metade não a reenvia: marca falhou para a pessoa conferir", { skip: pular }, async () => {
  const { pb, d, mensagens } = await montar();
  const { criarMissao } = await import("../src/core/missoes.ts");
  const alvo = Number(await criarMissao({ pedido: "alvo 2", agente: "atlas", autonomia: "propoe" }));
  const m = await pb.criarPedido(q, { tipo: "mensagem", conta: "ana", terminal: "notebook", missao: alvo, resumo: "Mandar?", cartao: { ...cartao, tipo: "mensagem", missao: alvo, pedido: `meio ${Date.now()}` } });
  await decidir(m.aprovacao, "aprovada");
  await q(`UPDATE atlas.pedidos SET estado='assumido' WHERE id=$1`, [m.id]);   // o core caiu entre assumir e entregar
  await pb.retomarPedidos(q, d);
  assert.equal(mensagens.length, 0);
  const p = await pb.lerPedido(q, m.id, "ana");
  assert.equal(p?.estado, "falhou"); assert.match(p!.motivo!, /reiniciou/);
});

test("negar e expirar ao mesmo tempo deixam uma linha só na trilha", { skip: pular }, async () => {
  const { pb, d } = await montar();
  const n = await pb.criarPedido(q, { tipo: "abrir", conta: "ana", terminal: "notebook", missao: null, resumo: "Abrir?", cartao: { ...cartao, pedido: `corrida ${Date.now()}` } });
  await decidir(n.aprovacao, "negada");
  await Promise.all([pb.concluirPedido(q, d, n.aprovacao), pb.concluirPedido(q, d, n.aprovacao), pb.expirarPedidos(q, d)]);
  assert.equal((await q(`SELECT 1 FROM atlas.trilha_terminal WHERE ferramenta='decisão' AND resumo LIKE $1`, [`pedido ${n.id}:%`])).length, 1);
});

test("o registro de onde veio o pedido não duplica com entregas ao mesmo tempo", { skip: pular }, async () => {
  const { pb } = await montar();
  const { criarMissao } = await import("../src/core/missoes.ts");
  const id = Number(await criarMissao({ pedido: "dup", agente: "atlas", autonomia: "propoe" }));
  const dados = { sentido: "recebido", origem: { tipo: "outro-pacote", pacote: "atlas", pacote_nome: "Atlas", missao: 1 }, agente: "atlas", modo: "propoe", aprovacao: 5 };
  await Promise.all([1, 2, 3, 4].map(() => pb.anotarRecebido(q, id, dados, "ana")));
  assert.equal((await q(`SELECT 1 FROM atlas.eventos WHERE missao_id=$1 AND tipo='pedido'`, [id])).length, 1);
});

test("cartão do terminal negado na missão não deixa a entrega da missão como parcial", { skip: pular }, async () => {
  const { pb, d } = await montar();
  const { criarMissao, recusasDaMissao } = await import("../src/core/missoes.ts");
  const alvo = Number(await criarMissao({ pedido: "alvo 3", agente: "atlas", autonomia: "propoe" }));
  const m = await pb.criarPedido(q, { tipo: "mensagem", conta: "ana", terminal: "notebook", missao: alvo, resumo: "Mandar?", cartao: { ...cartao, tipo: "mensagem", missao: alvo, pedido: `nega ${Date.now()}` } });
  await decidir(m.aprovacao, "negada"); await pb.concluirPedido(q, d, m.aprovacao);
  assert.equal(await recusasDaMissao(alvo), 0);
});
