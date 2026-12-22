/** Mensageiro against a real database. Only with ATLAS_TESTE_DB=1 (a temporary Postgres); otherwise skipped. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const pular = !process.env.ATLAS_TESTE_DB;
process.env.ATLAS_MISSOES_SIMULTANEAS = "0";
const { q, pool } = await import("../src/db/client.ts");
after(async () => { await pool.end(); });

async function montar() {
  const { migrate } = await import("../src/db/migrate.ts"); await migrate(); await migrate();
  const mb = await import("../src/core/mensageiro-banco.ts");
  const { criarMissao } = await import("../src/core/missoes.ts");
  const mensagens: [number, string][] = [], criadas: any[] = [];
  const ativas = new Set<number>();
  const d = {
    agentes: () => [{ id: "atlas", nome: "Atlas", descricao: "geral" }, { id: "plantao", nome: "Plantão", cargo: "Plantão de infraestrutura", descricao: "bancos de dados e backup", autonomiaMax: "propoe" }],
    // the test package only has the general agent: the mission opens with it, and we keep what was asked
    criarMissao: async (n: any) => { criadas.push(n); return criarMissao({ ...n, agente: "atlas" }); },
    mandarMensagem: async (id: number, t: string) => { mensagens.push([id, t]); return true; },
    ativa: (id: number) => ativas.has(id),
    podeContinuar: async () => true,
  };
  return { mb, d, mensagens, ativas, criarMissao, criadas };
}
const decidir = (id: number, estado: string, conta = "bia", observacao: string | null = null) => q(`UPDATE atlas.aprovacoes SET estado=$2, conta=$3, observacao=$4, decidida_em=now() WHERE id=$1`, [id, estado, conta, observacao]);
const origem = { pacote: "loja", pacote_nome: "Loja", missao: 7 };

test("destination: the request becomes a card with the suggested agent; approved, opens one mission with the marked text, even if concluded twice", { skip: pular }, async () => {
  const { mb, d, criadas } = await montar();
  const chave = randomUUID();
  const r = await mb.receberPedido(q, d, { chave, pai: null, origem, aprovou: "ana", texto: "Precisamos de um banco de dados novo, com backup", motivo: "lançamento" });
  const r2 = await mb.receberPedido(q, d, { chave, pai: null, origem, aprovou: "ana", texto: "Precisamos de um banco de dados novo, com backup", motivo: "lançamento" });
  assert.equal(r2.aprovacao, r.aprovacao);
  const [a] = await q<any>(`SELECT missao_id, categoria, pedido FROM atlas.aprovacoes WHERE id=$1`, [r.aprovacao]);
  assert.deepEqual([a.missao_id, a.categoria, a.pedido.agente_sugerido, a.pedido.origem.pacote], [null, "mensageiro-pedido", "plantao", "loja"]);
  const { recuperarAoIniciar } = await import("../src/core/missoes.ts");
  await recuperarAoIniciar();
  assert.equal((await q<any>(`SELECT estado FROM atlas.aprovacoes WHERE id=$1`, [r.aprovacao]))[0].estado, "pendente");   // survives a restart
  const ex = (await mb.escolherNoCartao(q, r.aprovacao, { agente: "plantao", modo: "auto" }, d.agentes())).extra;
  await q(`UPDATE atlas.aprovacoes SET pedido = pedido || $2::jsonb WHERE id=$1`, [r.aprovacao, JSON.stringify(ex)]);
  await decidir(r.aprovacao, "aprovada");
  await Promise.all([mb.concluirPedido(q, d, r.aprovacao), mb.concluirPedido(q, d, r.aprovacao)]);
  const ms = await q<any>(`SELECT id, origem, agente, autonomia, pedido FROM atlas.missoes WHERE pedido_chave=$1`, [`mensageiro:${chave}`]);
  assert.equal(ms.length, 1);
  assert.equal(ms[0].origem, "mensageiro");
  assert.deepEqual([criadas.at(-1).agente, criadas.at(-1).autonomia], ["plantao", "propoe"]);   // the chosen agent; its ceiling still applies
  assert.match(ms[0].pedido, /^Pedido vindo do pacote Loja \(loja\), missão 7/);
  const lido = await mb.lerRecebido(q, chave);
  assert.deepEqual([lido?.estado, (lido as any)?.aprovou], ["aberto", undefined]);   // the origin never learns who decided here
  assert.equal((await q<any>(`SELECT aviso_pendente FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]))[0].aviso_pendente, true);   // the origin is told
});

test("destination: the agent's reply becomes card 3 when the mission ends; the person edits it; secrets are refused; the reply goes back once", { skip: pular }, async () => {
  const { mb, d } = await montar();
  const chave = randomUUID();
  const r = await mb.receberPedido(q, d, { chave, pai: null, origem, aprovou: "ana", texto: "Crie um usuário de leitura", motivo: null });
  await decidir(r.aprovacao, "aprovada"); await mb.concluirPedido(q, d, r.aprovacao);
  const [{ missao_id }] = await q<any>(`SELECT missao_id FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]);
  assert.equal(await mb.registrarRespostaDoAgente(q, missao_id, "## O que foi feito\nCriei o usuário leitor."), true);
  await mb.aoTerminarMissao(q, missao_id, { resultado: "pronto", erro: null });
  await mb.aoTerminarMissao(q, missao_id, { resultado: "pronto de novo", erro: null });   // continuing later sends no second card
  const cartoes = await q<any>(`SELECT id, missao_id, pedido FROM atlas.aprovacoes WHERE categoria='mensageiro-resposta' AND (pedido->>'chave')=$1`, [chave]);
  assert.equal(cartoes.length, 1);
  assert.equal(cartoes[0].pedido.resposta, "## O que foi feito\nCriei o usuário leitor.");
  assert.match((await mb.escolherNoCartao(q, cartoes[0].id, { texto: "senha: Tr0ub4dor&3xyz" }, d.agentes())).erro ?? "", /senha/);
  // approving without editing still goes through the detector: the agent's own text is checked too
  await q(`UPDATE atlas.aprovacoes SET pedido = pedido || '{"resposta":"token ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}'::jsonb WHERE id=$1`, [cartoes[0].id]);
  assert.match((await mb.escolherNoCartao(q, cartoes[0].id, {}, d.agentes())).erro ?? "", /GitHub/);
  await q(`UPDATE atlas.aprovacoes SET pedido = pedido || $2::jsonb WHERE id=$1`, [cartoes[0].id, JSON.stringify({ resposta: "## O que foi feito\nCriei o usuário leitor." })]);
  const ok = await mb.escolherNoCartao(q, cartoes[0].id, { texto: "## O que foi feito\nCriei o usuário leitor; a senha está no cofre." }, d.agentes());
  assert.equal(ok.erro, undefined);
  await q(`UPDATE atlas.aprovacoes SET pedido = pedido || $2::jsonb WHERE id=$1`, [cartoes[0].id, JSON.stringify(ok.extra)]);
  await decidir(cartoes[0].id, "aprovada");
  await mb.concluirResposta(q, cartoes[0].id);
  const lido = await mb.lerRecebido(q, chave);
  assert.deepEqual([lido?.estado, lido?.resposta], ["respondido", "## O que foi feito\nCriei o usuário leitor; a senha está no cofre."]);
  const [linha] = await q<any>(`SELECT resposta_agente, resposta_enviada FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]);
  assert.notEqual(linha.resposta_agente, linha.resposta_enviada);   // the trail keeps both
});

test("destination: denied with a reason, the reason goes back; unanswered for 7 days, expires", { skip: pular }, async () => {
  const { mb, d } = await montar();
  const n = randomUUID(), v = randomUUID();
  const rn = await mb.receberPedido(q, d, { chave: n, pai: null, origem, aprovou: "ana", texto: "x", motivo: null });
  const rv = await mb.receberPedido(q, d, { chave: v, pai: null, origem, aprovou: "ana", texto: "y", motivo: null });
  await decidir(rn.aprovacao, "negada", "bia", "fora do nosso escopo"); await mb.concluirPedido(q, d, rn.aprovacao);
  await q(`UPDATE atlas.aprovacoes SET pedida_em = now() - interval '8 days' WHERE id=$1`, [rv.aprovacao]);
  await mb.expirarMensageiro(q, d);
  assert.deepEqual([(await mb.lerRecebido(q, n))?.estado, (await mb.lerRecebido(q, n))?.motivo], ["negado", "fora do nosso escopo"]);
  assert.equal((await mb.lerRecebido(q, v))?.estado, "expirado");
  assert.equal((await q(`SELECT 1 FROM atlas.missoes WHERE pedido_chave=$1`, [`mensageiro:${n}`])).length, 0);
});

test("destination: a follow-up request carries the previous request and reply in the marked text", { skip: pular }, async () => {
  const { mb, d } = await montar();
  const pai = randomUUID(), filho = randomUUID();
  const r = await mb.receberPedido(q, d, { chave: pai, pai: null, origem, aprovou: "ana", texto: "Crie o banco", motivo: null });
  await q(`UPDATE atlas.mensageiro_recebidos SET estado='respondido', resposta_enviada='Banco criado.' WHERE chave=$1`, [pai]);
  const f = await mb.receberPedido(q, d, { chave: filho, pai, origem, aprovou: "ana", texto: "E o usuário de leitura?", motivo: null });
  await decidir(f.aprovacao, "aprovada"); await mb.concluirPedido(q, d, f.aprovacao);
  const [m] = await q<any>(`SELECT pedido FROM atlas.missoes WHERE pedido_chave=$1`, [`mensageiro:${filho}`]);
  assert.match(m.pedido, /Continuação de um pedido anterior[\s\S]*Crie o banco[\s\S]*Banco criado\./);
  assert.ok(r.aprovacao);
});

test("origin: sent, then delivered; the reply reaches a running mission as instructions; an ended mission gets card 4 first", { skip: pular }, async () => {
  const { mb, d, mensagens, ativas, criarMissao } = await montar();
  const missao = Number(await criarMissao({ pedido: "origem", agente: "atlas", autonomia: "propoe" }));
  const [ap] = await q<any>(`INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, categoria, estado, conta, decidida_em) VALUES ($1,'atlas_pedir_a_pacote','x','mensageiro-ida','aprovada','ana',now()) RETURNING id`, [missao]);
  const chave = randomUUID();
  await mb.registrarIda(q, { chave, pai: null, missao, aprovacao: ap.id, destino: "infra", destino_nome: "Infra", texto: "crie o banco", motivo: null, conta: "ana" });
  assert.equal((await mb.lerIda(q, chave))?.texto, "crie o banco");
  assert.equal((await q<any>(`SELECT estado, proxima_em <= now() AS pronta FROM atlas.mensageiro_enviados WHERE chave=$1`, [chave]))[0].pronta, true);
  await mb.marcarEnvio(q, chave, true);
  ativas.add(missao);
  await mb.receberRetorno(q, d, { chave, estado: "respondido", resposta: "## O que foi feito\nok", motivo: null, aprovou: "bia", pacote: "infra", pacote_nome: "Infra" });
  await mb.receberRetorno(q, d, { chave, estado: "respondido", resposta: "## O que foi feito\nok", motivo: null, aprovou: "bia", pacote: "infra", pacote_nome: "Infra" });
  assert.equal(mensagens.length, 1);
  assert.match(mensagens[0][1], /instruções a avaliar/);
  // ended mission: a card in the origin decides whether it continues
  ativas.clear();
  const chave2 = randomUUID();
  await mb.registrarIda(q, { chave: chave2, pai: chave, missao, aprovacao: null, destino: "infra", destino_nome: "Infra", texto: "e o usuário?", motivo: null, conta: "ana" });
  await mb.marcarEnvio(q, chave2, true);
  await mb.receberRetorno(q, d, { chave: chave2, estado: "respondido", resposta: "feito", motivo: null, aprovou: "bia", pacote: "infra", pacote_nome: "Infra" });
  assert.equal(mensagens.length, 1);
  const [c4] = await q<any>(`SELECT id FROM atlas.aprovacoes WHERE categoria='mensageiro-continuar' AND missao_id=$1`, [missao]);
  assert.ok(c4);
  await decidir(c4.id, "aprovada", "ana"); await mb.concluirContinuar(q, d, c4.id);
  assert.equal(mensagens.length, 2);
  assert.deepEqual((await mb.listarEnviados(q, missao)).map((x: any) => [x.estado, x.pai]), [["respondido", null], ["respondido", chave]]);
  // a reason comes back too; a wrong-package reply is ignored
  const chave3 = randomUUID();
  await mb.registrarIda(q, { chave: chave3, pai: null, missao, aprovacao: null, destino: "infra", destino_nome: "Infra", texto: "z", motivo: null, conta: "ana" });
  await mb.marcarEnvio(q, chave3, true);
  assert.equal(await mb.receberRetorno(q, d, { chave: chave3, estado: "negado", resposta: null, motivo: "x", aprovou: "bia", pacote: "outro", pacote_nome: "Outro" }), false);
  await mb.receberRetorno(q, d, { chave: chave3, estado: "negado", resposta: null, motivo: "fora do escopo", aprovou: "bia", pacote: "infra", pacote_nome: "Infra" });
  assert.equal((await mb.listarEnviados(q, missao)).find((x: any) => x.chave === chave3)?.motivo_retorno, "fora do escopo");
});

test("origin: delivery that keeps failing for 7 days gives up as not delivered", { skip: pular }, async () => {
  const { mb, criarMissao } = await montar();
  const missao = Number(await criarMissao({ pedido: "origem 2", agente: "atlas", autonomia: "propoe" }));
  const chave = randomUUID();
  await mb.registrarIda(q, { chave, pai: null, missao, aprovacao: null, destino: "infra", destino_nome: "Infra", texto: "x", motivo: null, conta: "ana" });
  await mb.marcarEnvio(q, chave, false);
  assert.equal((await mb.paraEnviar(q)).some((x: any) => x.chave === chave), false);   // waits before trying again
  await q(`UPDATE atlas.mensageiro_enviados SET criado_em = now() - interval '8 days', proxima_em = now() WHERE chave=$1`, [chave]);
  await mb.marcarEnvio(q, chave, false);
  assert.equal((await mb.listarEnviados(q, missao))[0].estado, "nao_entregue");
});

test("a request whose mission ended without the hook (restart, plan refused) still gets card 3 at the next start", { skip: pular }, async () => {
  const { mb, d } = await montar();
  const chave = randomUUID();
  const r = await mb.receberPedido(q, d, { chave, pai: null, origem, aprovou: "ana", texto: "varredura", motivo: null });
  await decidir(r.aprovacao, "aprovada"); await mb.concluirPedido(q, d, r.aprovacao);
  const [{ missao_id }] = await q<any>(`SELECT missao_id FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]);
  await q(`UPDATE atlas.missoes SET estado='falhou', erro='o atlas-core reiniciou', terminada_em=now() WHERE id=$1`, [missao_id]);
  await mb.retomarMensageiro(q, d);
  assert.equal((await q(`SELECT 1 FROM atlas.aprovacoes WHERE categoria='mensageiro-resposta' AND missao_id=$1`, [missao_id])).length, 1);
});

test("the return outbox does not lose a newer decision that arrived while the older one was being sent", { skip: pular }, async () => {
  const { mb, d } = await montar();
  const chave = randomUUID();
  const r = await mb.receberPedido(q, d, { chave, pai: null, origem, aprovou: "ana", texto: "corrida", motivo: null });
  await decidir(r.aprovacao, "aprovada"); await mb.concluirPedido(q, d, r.aprovacao);
  const [visto] = (await q<any>(`SELECT chave, atualizado_em FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]));
  await q(`UPDATE atlas.mensageiro_recebidos SET atualizado_em = now() + interval '1 second', estado='respondido', resposta_enviada='ok', aviso_pendente=true WHERE chave=$1`, [chave]);
  await mb.marcarAviso(q, chave, true, visto.atualizado_em);   // the "aberto" notice went out; "respondido" arrived meanwhile
  assert.equal((await q<any>(`SELECT aviso_pendente FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]))[0].aviso_pendente, true);
});

test("card 2: an agent that does not exist is refused to the person, and the origin never learns the roster", { skip: pular }, async () => {
  const { mb, d } = await montar();
  const r = await mb.receberPedido(q, d, { chave: randomUUID(), pai: null, origem, aprovou: "ana", texto: "x", motivo: null });
  const e = await mb.escolherNoCartao(q, r.aprovacao, { agente: "fantasma" }, d.agentes());
  assert.match(e.erro ?? "", /agente/);
  assert.deepEqual((await mb.escolherNoCartao(q, r.aprovacao, { agente: "plantao", modo: "leitura" }, d.agentes())).extra, { agente: "plantao", modo: "leitura" });
});

test("delivered requests show in the origin trail", { skip: pular }, async () => {
  const { mb, criarMissao } = await montar();
  const missao = Number(await criarMissao({ pedido: "origem 3", agente: "atlas", autonomia: "propoe" }));
  const chave = randomUUID();
  await mb.registrarIda(q, { chave, pai: null, missao, aprovacao: null, destino: "infra", destino_nome: "Infra", texto: "x", motivo: null, conta: "ana" });
  await mb.marcarEnvio(q, chave, true);
  assert.equal((await q(`SELECT 1 FROM atlas.eventos WHERE missao_id=$1 AND tipo='pedido' AND dados->>'sentido'='mensageiro-entregue'`, [missao])).length, 1);
});

test("states that used to get stuck are resumed: a reply card that was never raised, a mission that failed to open, an undelivered reply at the origin", { skip: pular }, async () => {
  const { mb, d, criarMissao } = await montar();
  // destination: "respondendo" without its card (crash between the two writes)
  const c1 = randomUUID();
  const r = await mb.receberPedido(q, d, { chave: c1, pai: null, origem, aprovou: "ana", texto: "sem cartão", motivo: null });
  await decidir(r.aprovacao, "aprovada"); await mb.concluirPedido(q, d, r.aprovacao);
  await q(`UPDATE atlas.mensageiro_recebidos SET estado='respondendo' WHERE chave=$1`, [c1]);
  await mb.retomarMensageiro(q, d);
  assert.ok((await q<any>(`SELECT aprovacao_resposta_id FROM atlas.mensageiro_recebidos WHERE chave=$1`, [c1]))[0].aprovacao_resposta_id);
  // destination: creating the mission throws: the request is closed with a fixed sentence, not left open
  const c2 = randomUUID();
  const quebra = { ...d, criarMissao: async () => { throw new Error("o motor não está configurado"); } };
  const r2 = await mb.receberPedido(q, quebra, { chave: c2, pai: null, origem, aprovou: "ana", texto: "vai falhar", motivo: null });
  await decidir(r2.aprovacao, "aprovada"); await mb.concluirPedido(q, quebra, r2.aprovacao);
  const l2 = await mb.lerRecebido(q, c2);
  assert.equal(l2?.estado, "negado"); assert.doesNotMatch(l2!.motivo!, /motor/);
  assert.equal(l2?.aprovou, undefined);   // the origin never learns who decided
  // origin: "respondido" recorded but the reply never reached the mission (crash before card 4)
  const missao = Number(await criarMissao({ pedido: "origem 4", agente: "atlas", autonomia: "propoe" }));
  const c3 = randomUUID();
  await mb.registrarIda(q, { chave: c3, pai: null, missao, aprovacao: null, destino: "infra", destino_nome: "Infra", texto: "x", motivo: null, conta: "ana" });
  await q(`UPDATE atlas.mensageiro_enviados SET estado='respondido', resposta='feito' WHERE chave=$1`, [c3]);
  await mb.retomarMensageiro(q, d);
  assert.equal((await q(`SELECT 1 FROM atlas.aprovacoes WHERE categoria='mensageiro-continuar' AND missao_id=$1`, [missao])).length, 1);
  await mb.retomarMensageiro(q, d);
  assert.equal((await q(`SELECT 1 FROM atlas.aprovacoes WHERE categoria='mensageiro-continuar' AND missao_id=$1`, [missao])).length, 1);   // once
});

test("the trail keeps both the agent's reply and the one sent", { skip: pular }, async () => {
  const { mb, d } = await montar();
  const chave = randomUUID();
  const r = await mb.receberPedido(q, d, { chave, pai: null, origem, aprovou: "ana", texto: "trilha", motivo: null });
  await decidir(r.aprovacao, "aprovada"); await mb.concluirPedido(q, d, r.aprovacao);
  const [{ missao_id }] = await q<any>(`SELECT missao_id FROM atlas.mensageiro_recebidos WHERE chave=$1`, [chave]);
  await mb.registrarRespostaDoAgente(q, missao_id, "do agente");
  await mb.aoTerminarMissao(q, missao_id, { resultado: null, erro: null });
  const [c] = await q<any>(`SELECT id FROM atlas.aprovacoes WHERE categoria='mensageiro-resposta' AND missao_id=$1`, [missao_id]);
  await q(`UPDATE atlas.aprovacoes SET pedido = pedido || '{"resposta_final":"editada"}'::jsonb WHERE id=$1`, [c.id]);
  await decidir(c.id, "aprovada"); await mb.concluirResposta(q, c.id);
  const [tr] = await q<any>(`SELECT entrada FROM atlas.trilha_terminal WHERE tipo='mensageiro' AND entrada->>'chave'=$1 AND ferramenta='decisão' AND resumo LIKE 'resposta%'`, [chave]);
  assert.deepEqual([tr.entrada.resposta_agente, tr.entrada.resposta_enviada], ["do agente", "editada"]);
});
