import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  configurarFormato, notaDaMissao, entradaChamado, linhaDeEvento, semSegredos, lerFrontmatter, secao, caminhoSeguro,
  anexarEntrada, notaChamadoNova, dataDeBordo, chamadosDaMissao,
} from "../src/core/diario/formato.ts";
import { lerMapaDiario } from "../src/core/diario/mapa.ts";

configurarFormato({ operador: "Ana", sistema: "Jira", fuso: "America/Sao_Paulo" });
export const M = {
  id: 9, titulo: "Follow-up PROJ-12: disco cheio", pedido: "olhe o PROJ-12", agente: "triador", modelo: "m", autonomia: "leitura",
  estado: "concluida", erro: null, sessao: "s-1", comando_retomar: "cd /x && claude --resume s-1", custo_usd: 0.42, turnos: 7,
  contexto_tipo: "chamado", contexto_ref: "PROJ-12", origem: "followup", criada_em: "2026-11-17T12:00:00Z", iniciada_em: "2026-11-17T12:01:00Z", terminada_em: "2026-11-17T12:09:00Z",
  resultado: "## Próximo passo\nCobrar o Rui.\n\n## Decisão\nFica no DevOps. Causa nossa.\n\n## Para comentar no PROJ-12\n```jira\nOi @Rui Cliente, segue.\n```\n\n## Situação\nDisco em 92%.",
} as any;

test("nota da missão: frontmatter das sessões, três seções e o comando de retomar (porte)", () => {
  const { nome, md } = notaDaMissao(M);
  assert.match(nome, /^2026-11-17 Missão 9 .+\.md$/);
  const { meta, corpo } = lerFrontmatter(md);
  for (const k of ["session_id", "plataforma", "titulo", "diretorio", "inicio", "fim", "retomar", "chamados", "tags"]) assert.ok(k in meta, k);
  assert.equal(meta.plataforma, "atlas");
  assert.deepEqual(meta.chamados, ["PROJ-12"]);
  assert.match(secao(corpo, "Resumo"), /^Próximo passo: .+\nDecisão: Fica no DevOps/);
  assert.match(secao(corpo, "Chamados"), /^- \[\[PROJ-12\]\] trabalhado, Fica no DevOps/);
  assert.match(corpo, /`cd \/x && claude --resume /);
  assert.equal(notaDaMissao(M, "2026-11-17 nome antigo.md").nome, "2026-11-17 nome antigo.md");
});

test("entrada do chamado e linhas dos cliques com o operador e o sistema do pacote", () => {
  const e = entradaChamado(M, "2026-11-17 Missão 9 x.md");
  assert.match(e, /^### 2026-11-17 09:09 · \[\[2026-11-17 Missão 9 x\]\]\n/);
  assert.match(e, /\*\*Versão curta sugerida para o Jira \(o Ana posta\):\*\*\n> Oi @Rui Cliente, segue\./);
  assert.match(entradaChamado({ ...M, estado: "falhou", erro: "teto de custo" }, "n.md"), /a missão falhou: teto de custo/);
  assert.match(linhaDeEvento({ tipo: "comentario", texto: "a\nb", url: "u" }), /\*\*Comentário postado no Jira\*\* pelo Atlas, com o clique do Ana.*\n> a\n> b/);
  assert.match(linhaDeEvento({ tipo: "encaminhado", time: "REDES" }), /\*\*Encaminhado para REDES\*\*.*aprovação do Ana/);
  assert.match(linhaDeEvento({ tipo: "chamado-aberto", alerta: "Disco" }), /alerta "Disco"/);
  assert.deepEqual(chamadosDaMissao({ ...M, contexto_tipo: "caso", contexto_ref: "host:X", titulo: "olhar OPS-12 e PROJ-3" }), ["OPS-12", "PROJ-3"]);
});

test("semSegredos, anexar, caminho seguro e data de bordo (porte)", () => {
  const t = semSegredos("token=abc123 senha: x9 Authorization: Bearer abcdefghijklmnopqrstuv glpat-" + "abcdefghij1234567890 ok");
  assert.doesNotMatch(t, /abc123|x9 |abcdefghijklmnopqrstuv|glpat-abcdef/);
  const base = notaChamadoNova("PROJ-1", "https://j/browse/PROJ-1");
  assert.match(base, /\[Abrir no Jira\]\(https:\/\/j\/browse\/PROJ-1\)/);
  const um = anexarEntrada(base, "### a\nx");
  assert.ok(um.startsWith(base.trimEnd()));
  assert.match(anexarEntrada("# K\n\n## Histórico\n\n### z\nmeu texto\n", "### c"), /### z\nmeu texto\n\n### c\n$/);
  assert.match(anexarEntrada("# K\n", "### c"), /## Histórico\n\n### c\n$/);
  for (const r of ["../x.md", "/etc/passwd.md", "Sessoes/../../x.md", "Sessoes/a.txt", "", "./a.md"]) assert.equal(caminhoSeguro(r), null, r);
  assert.equal(dataDeBordo("2026-11-17T12:00:00"), "2026.321");
});

test("mapa: pasta relativa dentro do pacote; .., absoluta e symlink para fora são recusados", () => {
  const p = mkdtempSync(join(tmpdir(), "diario-")); mkdirSync(join(p, ".atlas")); mkdirSync(join(p, "notas"));
  const fora = mkdtempSync(join(tmpdir(), "fora-")); symlinkSync(fora, join(p, "link"));
  const y = (pasta: string) => { writeFileSync(join(p, ".atlas", "pacote.yaml"), `nome: T\ndiario: { pasta: ${pasta}, sistema: Jira, obsidian: { vault: v } }\n`); return lerMapaDiario(p); };
  const m = y("notas")!;
  assert.equal(m.sessoes, "Sessoes");
  assert.equal(m.pasta_vault, "notas");
  assert.deepEqual(m.obsidian, { vault: "v" });
  for (const ruim of ["../x", "/tmp", "link"]) assert.throws(() => y(ruim), /pasta/, ruim);
});
