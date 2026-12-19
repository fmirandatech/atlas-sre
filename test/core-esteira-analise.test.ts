/** Esteira, fase 3: saída do modelo validada, chave de reaproveitamento, tetos e a classe que vale na tela. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { validarAnalise, chaveDedup } from "../src/core/esteira/analise.ts";
import { validarEsteira, mesclar } from "../src/core/configuracao.ts";
import { classeFinal, textoParaQuemDisparou, agruparFalhas } from "../ui/src/esteira-logica.ts";

test("validarAnalise: exige causa e correção, tira travessão, mensagem só para aplicação", () => {
  assert.equal(validarAnalise(null), null);
  assert.equal(validarAnalise({ classe: "x", causa: "a", correcao: "b" }), null);
  assert.equal(validarAnalise({ classe: "infra", causa: " ", correcao: "b" }), null);
  const a = validarAnalise({ classe: "aplicacao", causa: "faltou a variável — no KVM", correcao: "cadastrar", mensagem: "Oi — cadastra a variável", repo_sugerido: null, confianca: "alta" })!;
  assert.equal(a.causa, "faltou a variável, no KVM");
  assert.equal(a.mensagem, "Oi, cadastra a variável");
  const i = validarAnalise({ classe: "infra", causa: "disco", correcao: "prune", mensagem: "não devia vir", confianca: "?" })!;
  assert.equal(i.mensagem, null);
  assert.equal(i.confianca, "baixa");
});

test("chaveDedup: mesma (projeto, job, assinatura) reaproveita; job diferente não", () => {
  const f = { provedor: "gl", projeto_id: "10", job_nome: "build", assinatura_hash: "h" };
  assert.equal(chaveDedup(f), chaveDedup({ ...f }));
  assert.notEqual(chaveDedup(f), chaveDedup({ ...f, job_nome: "deploy" }));
  assert.notEqual(chaveDedup(f), chaveDedup({ ...f, projeto_id: "11" }));
});

test("configuração da esteira: padrão, limites e arquivo inválido volta ao padrão", () => {
  assert.deepEqual(validarEsteira({}), { ia_automatica: true, teto_diario_usd: 1, teto_por_analise_usd: 0.15 });
  assert.deepEqual(validarEsteira({ ia_automatica: false, teto_diario_usd: "2.5", teto_por_analise_usd: 0.1 }), { ia_automatica: false, teto_diario_usd: 2.5, teto_por_analise_usd: 0.1 });
  assert.throws(() => validarEsteira({ teto_diario_usd: 500 }), /teto diário/);
  assert.throws(() => validarEsteira({ teto_por_analise_usd: 0 }), /por análise/);
  assert.deepEqual(mesclar({ esteira: { teto_diario_usd: -1 } }).esteira, { ia_automatica: true, teto_diario_usd: 1, teto_por_analise_usd: 0.15 });
});

const F = (x: any = {}) => ({ id: 1, projeto_caminho: "g/app", squad: "S", squad_id: 1, repositorio_id: null, repo_papel: null, ref: "develop", job_nome: "build", job_url: null, pipeline_url: null,
  disparado_por: "dev1", linha_erro: "x", dica: null, classe: "indefinida", regra: null, status: "aberta", falhou_em: "2026-11-18T10:00:00Z", vezes: 1, assinatura_hash: "h", ...x });

test("a classe da análise vence a da regra, e a mensagem da análise substitui o modelo pronto", () => {
  const f = F({ analise: { classe: "infra", causa: "c", correcao: "r", mensagem: null, repo_sugerido: null, confianca: "alta", origem: "auto", custo_usd: 0.02 } });
  assert.equal(classeFinal(f), "infra");
  assert.equal(agruparFalhas([f])[0].infra, 1);
  assert.equal(textoParaQuemDisparou(F({ analise: { ...f.analise, classe: "aplicacao", mensagem: "Oi, corrige o teste" } })), "Oi, corrige o teste");
  assert.match(textoParaQuemDisparou(F()), /^Oi @dev1/);
});
