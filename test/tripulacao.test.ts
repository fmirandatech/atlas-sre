import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerPapel } from "../src/core/agentes.ts";
import { limitarAutonomia, estadoDaTripulacao, arquivoDoAgente, validarAgente, tripulacaoDaPasta, absorverCopiasIdenticas, gravarSobreposicao, resolverDivergencia, gravarAgente } from "../src/core/tripulacao.ts";
import { readdirSync, rmSync } from "node:fs";

test("lerPapel lê os campos da tripulação; autonomia_max inválida é ignorada", () => {
  const a = lerPapel("revisor", "---\nname: Revisor\ndescription: revisa MR\ncargo: Revisor de MR\ncor: \"#7aa2f7\"\navatar: revisor.png\nautonomia_max: leitura\n---\nRevise com cuidado.");
  assert.equal(a?.cargo, "Revisor de MR");
  assert.equal(a?.cor, "#7aa2f7");
  assert.equal(a?.avatar, "revisor.png");
  assert.equal(a?.autonomiaMax, "leitura");
  const b = lerPapel("x", "---\nname: X\nautonomia_max: tudo\navatar: ../../etc/passwd\ncor: red;}\n---\noi");
  assert.equal(b?.autonomiaMax, undefined);
  assert.equal(b?.avatar, undefined);
  assert.equal(b?.cor, undefined);
});

test("limitarAutonomia: o agente só restringe", () => {
  assert.equal(limitarAutonomia("auto-nao-prod", "leitura"), "leitura");
  assert.equal(limitarAutonomia("propoe", "plano"), "plano");
  assert.equal(limitarAutonomia("leitura", "propoe"), "leitura");
  assert.equal(limitarAutonomia("propoe", undefined), "propoe");
});

test("estadoDaTripulacao: trabalhando, esperando ou livre", () => {
  const ags = [{ id: "atlas" }, { id: "revisor" }, { id: "vigia" }] as any[];
  const m = [{ id: 3, agente: "revisor", estado: "rodando" }, { id: 4, agente: "vigia", estado: "aguardando" }, { id: 5, agente: "atlas", estado: "concluida" }];
  const e = estadoDaTripulacao(ags, m, [{ missao_id: 3 }]);
  assert.deepEqual(e.revisor, { estado: "esperando", missao: 3 });
  assert.deepEqual(e.vigia, { estado: "esperando", missao: 4 });
  assert.deepEqual(e.atlas, { estado: "livre" });
  assert.deepEqual(estadoDaTripulacao(ags, [{ id: 9, agente: "atlas", estado: "fila" }], []).atlas, { estado: "trabalhando", missao: 9 });
});

test("arquivoDoAgente gera o .md; validarAgente recusa id e campos ruins", () => {
  const md = arquivoDoAgente({ id: "revisor", nome: "Revisor", cargo: "Revisor de MR", descricao: "revisa MRs", cor: "#7aa2f7", autonomia_max: "leitura", instrucoes: "Revise.\n---\nnão quebra" });
  const a = lerPapel("revisor", md)!;
  assert.equal(a.nome, "Revisor"); assert.equal(a.cargo, "Revisor de MR"); assert.equal(a.autonomiaMax, "leitura");
  assert.match(a.sistema, /não quebra/);
  assert.ok(validarAgente({ id: "Ruim Id", nome: "x" }));
  assert.ok(validarAgente({ id: "atlas", nome: "x" }), "atlas é reservado");
  assert.ok(validarAgente({ id: "ok", nome: "x", cor: "javascript:" }));
  assert.equal(validarAgente({ id: "ok", nome: "Ok" }), null);
});

function pastaComProjeto() {
  const p = mkdtempSync(join(tmpdir(), "trip-"));
  mkdirSync(join(p, ".claude", "agents"), { recursive: true });
  mkdirSync(join(p, ".atlas", "agentes"), { recursive: true });
  writeFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "---\nname: Code Reviewer\ndescription: revisa\ntools: Read, Grep\n---\nRevise.");
  writeFileSync(join(p, ".claude", "agents", "ruim.md"), "sem frontmatter");
  return p;
}
const ids = (p: string) => tripulacaoDaPasta(p).filter((m) => !m.oculto).map((m) => m.agente.id);

test("os agentes do projeto (.claude/agents) entram na tripulação direto, com a origem", () => {
  const p = pastaComProjeto();
  writeFileSync(join(p, ".atlas", "agentes", "meu.md"), "---\nname: Meu\n---\nfaço.");
  const t = tripulacaoDaPasta(p);
  assert.deepEqual(t.map((m) => [m.agente.id, m.origem, !!m.erro]), [["meu", "atlas", false], ["code-reviewer", "projeto", false], ["ruim", "projeto", true]]);
  assert.equal(t[1].agente.sistema, "Revise.");
  // O projeto mudou o agente: a tripulação acompanha.
  writeFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "---\nname: Code Reviewer\ndescription: revisa\n---\nRevise com testes.");
  assert.equal(tripulacaoDaPasta(p)[1].agente.sistema, "Revise com testes.");
});

test("sobreposição: os campos do Atlas por cima do agente do projeto, sem tocar no arquivo dele", () => {
  const p = pastaComProjeto();
  const antes = readFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "utf8");
  gravarSobreposicao(p, "code-reviewer", { cargo: "Revisor de MR", cor: "#7aa2f7", autonomia_max: "leitura" });
  const m = tripulacaoDaPasta(p).find((x) => x.agente.id === "code-reviewer")!;
  assert.equal(m.origem, "projeto");
  assert.equal(m.agente.cargo, "Revisor de MR");
  assert.equal(m.agente.autonomiaMax, "leitura");
  assert.equal(m.agente.sistema, "Revise.");
  assert.equal(readFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "utf8"), antes);
  gravarSobreposicao(p, "code-reviewer", { oculto: true });
  assert.deepEqual(ids(p), []);
  assert.equal(tripulacaoDaPasta(p)[0].agente.cargo, "Revisor de MR", "ocultar mantém os campos");
  gravarSobreposicao(p, "code-reviewer", { oculto: false });
  assert.deepEqual(ids(p), ["code-reviewer"]);
  assert.throws(() => gravarSobreposicao(p, "nao-existe", { cor: "#000000" }), /projeto/);
  assert.throws(() => gravarSobreposicao(p, "code-reviewer", { cor: "javascript:" }), /cor/);
});

test("criar agente do Atlas com id de agente do projeto é recusado", () => {
  const p = pastaComProjeto();
  assert.throws(() => gravarAgente(p, { id: "code-reviewer", nome: "x" }), /projeto/);
});

test("cópia importada idêntica some sozinha; diferente fica marcada para a pessoa escolher", () => {
  const p = pastaComProjeto();
  writeFileSync(join(p, ".claude", "agents", "outro.md"), "---\nname: Outro\n---\nOriginal.");
  writeFileSync(join(p, ".atlas", "agentes", "code-reviewer.md"), readFileSync(join(p, ".claude", "agents", "code-reviewer.md")));
  writeFileSync(join(p, ".atlas", "agentes", "outro.md"), "---\nname: Outro\ncor: \"#ff0000\"\n---\nEditado no Atlas.");
  assert.deepEqual(absorverCopiasIdenticas(p), ["code-reviewer"]);
  assert.deepEqual(absorverCopiasIdenticas(p), []);
  assert.ok(readdirSync(join(p, ".atlas", "agentes")).some((x) => x.startsWith(".removido-code-reviewer-")));
  const t = tripulacaoDaPasta(p);
  const cr = t.find((m) => m.agente.id === "code-reviewer")!, ou = t.find((m) => m.agente.id === "outro")!;
  assert.equal(cr.origem, "projeto");
  assert.equal(ou.origem, "atlas");
  assert.equal(ou.divergente, true);
  assert.equal(ou.instrucoesDoProjeto, "Original.");
  assert.equal(ou.agente.sistema, "Editado no Atlas.");
});

test("divergência: usar a do projeto guarda a cópia e leva a cor; manter a do Atlas para de comparar", () => {
  const p = pastaComProjeto();
  writeFileSync(join(p, ".claude", "agents", "outro.md"), "---\nname: Outro\n---\nOriginal.");
  writeFileSync(join(p, ".atlas", "agentes", "outro.md"), "---\nname: Outro\ncor: \"#ff0000\"\n---\nEditado.");
  resolverDivergencia(p, "outro", "projeto");
  const m = tripulacaoDaPasta(p).find((x) => x.agente.id === "outro")!;
  assert.equal(m.origem, "projeto");
  assert.equal(m.agente.sistema, "Original.");
  assert.equal(m.agente.cor, "#ff0000");
  writeFileSync(join(p, ".claude", "agents", "mais.md"), "---\nname: Mais\n---\nA.");
  writeFileSync(join(p, ".atlas", "agentes", "mais.md"), "---\nname: Mais\n---\nB.");
  resolverDivergencia(p, "mais", "atlas");
  const k = tripulacaoDaPasta(p).find((x) => x.agente.id === "mais")!;
  assert.equal(k.origem, "atlas");
  assert.equal(k.divergente, false);
  assert.equal(k.agente.sistema, "B.");
  assert.throws(() => resolverDivergencia(p, "code-reviewer", "projeto"), /diverg/);
  gravarAgente(p, { id: "mais", nome: "Mais", instrucoes: "C." });
  assert.equal(tripulacaoDaPasta(p).find((x) => x.agente.id === "mais")!.divergente, false, "editar a versão do Atlas não traz a divergência de volta");
});

test("sobreposição sem o arquivo do projeto fica de fora, marcada como órfã", () => {
  const p = pastaComProjeto();
  gravarSobreposicao(p, "code-reviewer", { cor: "#7aa2f7" });
  rmSync(join(p, ".claude", "agents", "code-reviewer.md"));
  const t = tripulacaoDaPasta(p);
  assert.deepEqual(t.map((m) => [m.agente.id, m.orfa]), [["ruim", false], ["code-reviewer", true]]);
  assert.equal(t[1].oculto, true);
});

test("catálogo: todo agente pronto lê bem, tem cargo e teto de autonomia; adicionar não sobrescreve", async () => {
  const { catalogo, adicionarDoCatalogo, DIR_CATALOGO } = await import("../src/core/tripulacao.ts");
  const c = catalogo("/nao/existe");
  assert.ok(c.length >= 6);
  for (const a of c) { assert.ok(a.cargo, a.id); assert.ok(a.autonomia_max, a.id); assert.equal(a.ja, false); }
  const p = mkdtempSync(join(tmpdir(), "cat-"));
  assert.deepEqual(adicionarDoCatalogo(p, ["revisor-de-mr", "../x", "nao-existe"]), ["revisor-de-mr"]);
  assert.equal(readFileSync(join(p, ".atlas", "agentes", "revisor-de-mr.md"), "utf8"), readFileSync(join(DIR_CATALOGO, "revisor-de-mr.md"), "utf8"));
  assert.deepEqual(adicionarDoCatalogo(p, ["revisor-de-mr"]), []);
  assert.equal(catalogo(p).find((x) => x.id === "revisor-de-mr")?.ja, true);
});

test("arquivo de agente com YAML inválido é ignorado, não derruba a leitura", () => {
  assert.equal(lerPapel("x", "---\ndescription: a: b: c\n---\noi"), null);
});

test("rotas: listar absorve as cópias idênticas; salvar sem mudar o texto e remover não tocam no arquivo do projeto", async () => {
  const { rotasDaTripulacao } = await import("../src/core/tripulacao.ts");
  const p = pastaComProjeto();
  const original = readFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "utf8");
  writeFileSync(join(p, ".atlas", "agentes", "code-reviewer.md"), original);
  const r = rotasDaTripulacao(() => p);
  const u = new URL("http://x/");
  const l: any = (await r["GET /config/agentes"](u, null, {})).corpo;
  assert.deepEqual(l.agentes.map((a: any) => [a.id, a.origem, a.oculto]), [["code-reviewer", "projeto", false], ["ruim", "projeto", true]]);
  assert.equal((await r["POST /config/agentes"](u, { id: "code-reviewer", nome: "Code Reviewer", descricao: "revisa", cor: "#7aa2f7", instrucoes: "Revise." }, {})).status, 200);
  assert.equal((await r["POST /config/agentes/:id/remover"](u, null, { id: "code-reviewer" })).status, 200);
  assert.equal(readFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "utf8"), original);
  const m = tripulacaoDaPasta(p)[0];
  assert.equal(m.oculto, true);
  assert.equal(m.agente.cor, "#7aa2f7");
  assert.equal(m.agente.sistema, "Revise.");
  assert.equal((await r["POST /config/agentes/:id/voltar"](u, null, { id: "code-reviewer" })).status, 200);
  assert.equal(tripulacaoDaPasta(p)[0].oculto, false);
  assert.equal((await r["POST /config/agentes/:id/divergencia"](u, { usar: "x" }, { id: "code-reviewer" })).status, 400);
});

test("revisão: .atlas/agentes como link para .claude/agents não renomeia arquivo do projeto", async () => {
  const { symlinkSync } = await import("node:fs");
  const p = mkdtempSync(join(tmpdir(), "trip-"));
  mkdirSync(join(p, ".claude", "agents"), { recursive: true });
  mkdirSync(join(p, ".atlas"), { recursive: true });
  writeFileSync(join(p, ".claude", "agents", "rev.md"), "---\nname: Rev\n---\nR.");
  symlinkSync(join(p, ".claude", "agents"), join(p, ".atlas", "agentes"));
  assert.deepEqual(absorverCopiasIdenticas(p), []);
  assert.ok(existsSync(join(p, ".claude", "agents", "rev.md")));
});

test("revisão: arquivo ilegível em .claude/agents não derruba a tripulação", async () => {
  const { symlinkSync } = await import("node:fs");
  const p = pastaComProjeto();
  symlinkSync(join(p, "nao-existe.md"), join(p, ".claude", "agents", "quebrado.md"));
  mkdirSync(join(p, ".claude", "agents", "pasta.md"));
  assert.deepEqual(ids(p), ["code-reviewer"]);
});

test("revisão: YAML ruim no projeto aparece como erro, não como órfã, e fica fora do despacho", () => {
  const p = pastaComProjeto();
  gravarSobreposicao(p, "code-reviewer", { cor: "#7aa2f7" });
  writeFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "---\nname: [quebrado\n---\nR.");
  writeFileSync(join(p, ".claude", "agents", "outro.md"), "---\nname: [quebrado\n---\nR.");
  const t = tripulacaoDaPasta(p);
  assert.deepEqual(t.map((m) => [m.agente.id, m.orfa, m.oculto, !!m.erro]), [["code-reviewer", false, true, true], ["outro", false, true, true], ["ruim", false, true, true]]);
});

test("revisão: a temporária de gravarAgente não segue link plantado", async () => {
  const { symlinkSync } = await import("node:fs");
  const p = pastaComProjeto();
  const alvo = join(p, ".claude", "agents", "code-reviewer.md"), antes = readFileSync(alvo, "utf8");
  symlinkSync(alvo, join(p, ".atlas", "agentes", `novo.md.tmp-${process.pid}`));
  gravarAgente(p, { id: "novo", nome: "Novo", instrucoes: "x" });
  assert.equal(readFileSync(alvo, "utf8"), antes);
});

test("revisão: a sobreposição não sobe o teto de autonomia que o projeto declara", () => {
  const p = pastaComProjeto();
  writeFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "---\nname: CR\nautonomia_max: plano\n---\nR.");
  gravarSobreposicao(p, "code-reviewer", { autonomia_max: "livre" });
  assert.equal(tripulacaoDaPasta(p)[0].agente.autonomiaMax, "plano");
  gravarSobreposicao(p, "code-reviewer", { autonomia_max: "leitura" });
  assert.equal(tripulacaoDaPasta(p)[0].agente.autonomiaMax, "leitura");
});

test("revisão: resolver divergência a favor do projeto não perde os campos se a sobreposição falhar", () => {
  const p = pastaComProjeto();
  writeFileSync(join(p, ".atlas", "agentes", "code-reviewer.md"), "---\nname: CR\ncor: \"#ff0000\"\n---\nOutro.");
  resolverDivergencia(p, "code-reviewer", "projeto");
  assert.equal(tripulacaoDaPasta(p)[0].agente.cor, "#ff0000");
  assert.equal(readdirSync(join(p, ".atlas", "agentes")).filter((x) => x.startsWith(".removido-")).length, 1);
});

test("editar agente do projeto: grava nome, descrição e instruções no arquivo dele, mantendo o resto do cabeçalho", async () => {
  const { gravarDoProjeto } = await import("../src/core/tripulacao.ts");
  const p = pastaComProjeto();
  const arq = join(p, ".claude", "agents", "code-reviewer.md");
  writeFileSync(arq, "---\n# do time\nname: Code Reviewer\ndescription: revisa\ntools: Read, Grep\nmodel: sonnet\n---\nRevise.\n");
  assert.equal(gravarDoProjeto(p, "code-reviewer", { nome: "Code Reviewer", descricao: "revisa", instrucoes: "Revise." }), false, "sem mudança, o arquivo não é reescrito");
  assert.equal(gravarDoProjeto(p, "code-reviewer", { nome: "Revisor", descricao: "revisa MR", instrucoes: "Revise com testes." }), true);
  const t = readFileSync(arq, "utf8");
  assert.match(t, /# do time/);
  assert.match(t, /tools: Read, Grep/);
  assert.match(t, /model: sonnet/);
  assert.match(t, /name: Revisor/);
  assert.match(t, /\n---\nRevise com testes\.\n$/);
  assert.equal(tripulacaoDaPasta(p)[0].agente.sistema, "Revise com testes.");
  assert.throws(() => gravarDoProjeto(p, "nao-existe", { nome: "x", descricao: "", instrucoes: "" }), /projeto/);
  assert.throws(() => gravarDoProjeto(p, "code-reviewer", { nome: "", descricao: "", instrucoes: "" }), /nome/);
});

test("rota: salvar agente do projeto grava as instruções no projeto e os campos do Atlas na sobreposição", async () => {
  const { rotasDaTripulacao } = await import("../src/core/tripulacao.ts");
  const p = pastaComProjeto();
  const r = rotasDaTripulacao(() => p), u = new URL("http://x/");
  assert.equal((await r["POST /config/agentes"](u, { id: "code-reviewer", nome: "Revisor", descricao: "revisa", instrucoes: "Novo.", cor: "#7aa2f7" }, {})).status, 200);
  assert.match(readFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "utf8"), /tools: Read, Grep[\s\S]*---\nNovo\.\n$/);
  assert.doesNotMatch(readFileSync(join(p, ".claude", "agents", "code-reviewer.md"), "utf8"), /7aa2f7/, "a cor do Atlas não vai para o arquivo do projeto");
  const m = tripulacaoDaPasta(p)[0];
  assert.equal(m.agente.nome, "Revisor");
  assert.equal(m.agente.cor, "#7aa2f7");
});

test("pastas iguais (link): sobreposição recusada, para não sobrescrever o arquivo do projeto", async () => {
  const { symlinkSync } = await import("node:fs");
  const p = mkdtempSync(join(tmpdir(), "trip-"));
  mkdirSync(join(p, ".claude", "agents"), { recursive: true });
  mkdirSync(join(p, ".atlas"), { recursive: true });
  writeFileSync(join(p, ".claude", "agents", "rev.md"), "---\nname: Rev\n---\nR.");
  symlinkSync(join(p, ".claude", "agents"), join(p, ".atlas", "agentes"));
  assert.throws(() => gravarSobreposicao(p, "rev", { cor: "#000000" }), /mesma pasta/);
  assert.match(readFileSync(join(p, ".claude", "agents", "rev.md"), "utf8"), /R\./);
});
