import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, symlinkSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerMapaDiario } from "../src/core/diario/mapa.ts";
import { anexarAoChamado, registrarEvento, registrarMissao, notaDoChamado } from "../src/core/diario/gravar.ts";
import { configurarFormato } from "../src/core/diario/formato.ts";

configurarFormato({ operador: "Ana", sistema: "Jira" });
const url = (k: string) => `https://j/browse/${k}`;
function pacote() {
  const p = mkdtempSync(join(tmpdir(), "diario-g-")); mkdirSync(join(p, ".atlas")); mkdirSync(join(p, "notas"));
  writeFileSync(join(p, ".atlas", "pacote.yaml"), "nome: T\ndiario: { pasta: notas, sistema: Jira }\n");
  return { p, m: lerMapaDiario(p)! };
}
const arvore = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? arvore(join(d, e.name)).map((x) => `${e.name}/${x}`) : [e.name]);
const M = { id: 5, titulo: "Olhar PROJ-7", pedido: "x", agente: "a", estado: "concluida", erro: null, sessao: null, custo_usd: 0.1, turnos: 2,
  contexto_tipo: "chamado", contexto_ref: "PROJ-7", origem: "painel", criada_em: "2026-12-01T12:00:00Z", terminada_em: "2026-12-01T12:05:00Z", resultado: "feito" } as any;

function qFalso() {
  const notas = new Map<number, string>();
  return async (sql: string, p: any[] = []) => {
    if (/^SELECT caminho FROM atlas.notas_obsidian/.test(sql.trim())) return notas.has(p[0]) ? [{ caminho: notas.get(p[0]) }] : [];
    if (/INSERT INTO atlas.notas_obsidian/.test(sql)) { notas.set(p[0], p[1]); return []; }
    if (/FROM atlas.anexos/.test(sql)) return [];
    throw new Error(sql);
  };
}

test("chave hostil não escreve nada fora do diário", () => {
  const { p, m } = pacote();
  for (const k of ["../fora", "PROJ-1/../../x", "a\0b", "proj-1", "PROJ-1.md"]) assert.equal(anexarAoChamado(m, url, k, "### x"), null, k);
  assert.deepEqual(arvore(p).filter((x) => !x.startsWith(".atlas")), []);
});

test("concluir duas vezes: a mesma nota reescrita e duas entradas no chamado", async () => {
  const { p, m } = pacote();
  const q = qFalso();
  const c1 = await registrarMissao(m, q, url, M);
  const c2 = await registrarMissao(m, q, url, { ...M, resultado: "feito de novo" });
  assert.equal(c1, c2);
  assert.match(c1!, /^notas\/Sessoes\/2026-12-01 Missão 5 Olhar PROJ-7\.md$/);
  assert.equal(readdirSync(join(p, "notas", "Sessoes")).length, 1);
  assert.match(readFileSync(join(p, "notas", "Sessoes", readdirSync(join(p, "notas", "Sessoes"))[0]), "utf8"), /feito de novo/);
  const ch = readFileSync(join(p, "notas", "Chamados", "PROJ-7.md"), "utf8");
  assert.equal(ch.match(/^### /gm)!.length, 2);
  assert.match(ch, /\[Abrir no Jira\]\(https:\/\/j\/browse\/PROJ-7\)/);
});

test("nota do chamado editada à mão: a entrada vai para o fim, o resto fica", () => {
  const { p, m } = pacote();
  mkdirSync(join(p, "notas", "Chamados"));
  const mao = "# PROJ-9\n\nminhas notas\n\n## Histórico\n\n### antes\ntexto meu\n";
  writeFileSync(join(p, "notas", "Chamados", "PROJ-9.md"), mao);
  registrarEvento(m, url, "PROJ-9", { tipo: "encaminhado", time: "REDES" });
  const depois = readFileSync(join(p, "notas", "Chamados", "PROJ-9.md"), "utf8");
  assert.ok(depois.startsWith(mao.trimEnd()));
  assert.match(depois, /Encaminhado para REDES/);
  assert.match(notaDoChamado(m, "PROJ-9") ?? "", /minhas notas/);
});

test("symlink para fora na subpasta de chamados: recusado; pasta sem escrita: não lança", () => {
  const { p, m } = pacote();
  const fora = mkdtempSync(join(tmpdir(), "fora-"));
  symlinkSync(fora, join(p, "notas", "Chamados"));
  assert.equal(anexarAoChamado(m, url, "PROJ-1", "### x"), null);
  assert.deepEqual(readdirSync(fora), []);
  const b = pacote();
  chmodSync(join(b.p, "notas"), 0o500);
  try { assert.doesNotThrow(() => registrarEvento(b.m, url, "PROJ-2", { tipo: "comentario", texto: "oi" })); }
  finally { chmodSync(join(b.p, "notas"), 0o700); }
  assert.equal(existsSync(join(b.p, "notas", "Chamados", "PROJ-2.md")), false);
});

// ---- Revisão final do 3D ----
test("temporário pré-plantado como symlink para fora: nada é escrito fora", () => {
  const { p, m } = pacote();
  mkdirSync(join(p, "notas", "Chamados"), { recursive: true });
  const fora = mkdtempSync(join(tmpdir(), "vitima-"));
  symlinkSync(join(fora, "vitima.txt"), join(p, "notas", "Chamados", "ABC-1.md.atlas-tmp"));
  anexarAoChamado(m, url, "ABC-1", "### entrada atacante\nssh-rsa AAAA evil");
  assert.deepEqual(readdirSync(fora), []);
});

test("raiz inexistente embaixo de um symlink para fora: o mapa é recusado e nada é criado fora", () => {
  const p = mkdtempSync(join(tmpdir(), "diario-r-")); mkdirSync(join(p, ".atlas"));
  const fora = mkdtempSync(join(tmpdir(), "fora-r-"));
  symlinkSync(fora, join(p, "a"));
  writeFileSync(join(p, ".atlas", "pacote.yaml"), "nome: T\ndiario: { pasta: a/b }\n");
  assert.throws(() => lerMapaDiario(p), /pasta/);
  assert.deepEqual(readdirSync(fora), []);
});

test("subpasta trocada por symlink depois do mapa: nenhum diretório criado fora", () => {
  const { p, m } = pacote();
  const fora = mkdtempSync(join(tmpdir(), "fora-s-"));
  symlinkSync(fora, join(p, "notas", "Sessoes"));
  assert.equal(anexarAoChamado({ ...m, chamados: "Sessoes/x" }, url, "ABC-2", "### y"), null);
  assert.deepEqual(readdirSync(fora), []);
});

test("duas escritas concorrentes (processos diferentes) no mesmo chamado: as duas entradas ficam", async () => {
  const { p, m } = pacote();
  const { spawn } = await import("node:child_process");
  const script = (n: number) => `import("${join(process.cwd(), "src/core/diario/gravar.ts")}").then(async (g) => { const { lerMapaDiario } = await import("${join(process.cwd(), "src/core/diario/mapa.ts")}"); const m = lerMapaDiario(${JSON.stringify(p)}); for (let i = 0; i < 20; i++) g.anexarAoChamado(m, (k) => k, "PROJ-5", "### p${n} " + i); })`;
  await Promise.all([1, 2].map((n) => new Promise((ok) => spawn(process.execPath, ["--input-type=module", "-e", script(n)], { stdio: "ignore" }).on("exit", ok))));
  const t = readFileSync(join(p, "notas", "Chamados", "PROJ-5.md"), "utf8");
  assert.equal(t.match(/^### p\d /gm)!.length, 40);
  void m;
});

test("segredo em título, erro e entrega não chega ao diário; nota de outra origem com o mesmo nome não é sobrescrita", async () => {
  const { p, m } = pacote();
  const q = qFalso();
  const seg = "glpat-" + "abcdefghij1234567890";   // montado em duas partes: é um valor de teste, não um token
  await registrarMissao(m, q, url, { ...M, id: 6, titulo: `Olhar ${seg}`, estado: "falhou", erro: `Authorization: Bearer ${"x".repeat(20)}`, entrega: { tipo: "falha", resumo: `token=${seg}`, itens: [{ texto: "a", url: `http://x?private_token=${seg}` }] } });
  for (const f of arvore(join(p, "notas"))) assert.doesNotMatch(readFileSync(join(p, "notas", f), "utf8") + f, /glpat-abcdef|xxxxxxxxxxxxxxxxxxxx/, f);
  const alheia = join(p, "notas", "Sessoes", "2026-12-01 Missão 7 Olhar PROJ-7.md");
  writeFileSync(alheia, "---\nplataforma: claude-code\n---\nminha\n");
  await registrarMissao(m, q, url, { ...M, id: 7 });
  assert.equal(readFileSync(alheia, "utf8"), "---\nplataforma: claude-code\n---\nminha\n");
});
