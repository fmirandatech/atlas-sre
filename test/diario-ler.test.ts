import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerMapaDiario } from "../src/core/diario/mapa.ts";
import { entradaDaNota, resolverLink, rotasDoDiario } from "../src/core/diario/ler.ts";

function pacote() {
  const p = mkdtempSync(join(tmpdir(), "diario-l-")); mkdirSync(join(p, ".atlas"));
  for (const d of ["Sessoes", "Chamados", "Inv"]) mkdirSync(join(p, "notas", d), { recursive: true });
  writeFileSync(join(p, ".atlas", "pacote.yaml"), "nome: T\ndiario: { pasta: notas, leitura_extra: [Inv], obsidian: { vault: meu } }\n");
  const hoje = new Date().toISOString().slice(0, 10);
  writeFileSync(join(p, "notas", "Sessoes", `${hoje} A.md`), `---\nplataforma: copilot-cli\ntitulo: Drain\ninicio: ${hoje} 10:00\nchamados: [PROJ-1]\n---\n# Drain\n\n## Resumo\num\n`);
  writeFileSync(join(p, "notas", "Sessoes", `${hoje} B.md`), `---\nplataforma: atlas\ntitulo: Missão 3\ninicio: ${hoje} 11:00\nmissao: 3\n---\n# M\n\n## Resumo\ndois disco\n`);
  writeFileSync(join(p, "notas", "Inv", `${hoje} host.md`), `---\ntipo: pacote-atlas\ncaso: chamado:PROJ-2\n---\n# Y\n\nGerado.\n\n## Resumo\nabc\n`);
  writeFileSync(join(p, "notas", "Chamados", "PROJ-1.md"), "# PROJ-1\n");
  return { p, m: lerMapaDiario(p)! };
}
const u = (s: string) => new URL(`http://x${s}`);
const qFalso = async (_: string, p: any[] = []) => (p[0] === 3 ? [{ caminho: "notas/Sessoes/" + new Date().toISOString().slice(0, 10) + " B.md" }] : []);

test("entrada da nota: sessão, missão e investigador (porte)", () => {
  const s = entradaDaNota("Sessoes/2026-11-14 X.md", "---\nplataforma: copilot-cli\ntitulo: Drain\ninicio: 2026-11-14 18:04\nchamados: [PROJ-1, PROJ-2]\n---\n# Drain\n\n## Resumo\nlinha um\nlinha dois\n", 0).e;
  assert.deepEqual([s.plataforma, s.chamados, s.resumo, s.inicio], ["copilot-cli", ["PROJ-1", "PROJ-2"], "linha um linha dois", "2026-11-14T18:04:00"]);
  const p = entradaDaNota("Inv/2026-11-16 host.md", "---\ntipo: pacote-atlas\ncaso: chamado:PROJ-9\n---\n# Y\n\n## Resumo\nabc\n", 0).e;
  assert.deepEqual([p.plataforma, p.chamados], ["investigador", ["PROJ-9"]]);
  // Caso que não é chave de chamado (um alerta, um host) não entra nos chamados.
  assert.deepEqual(entradaDaNota("Inv/x.md", "---\ntipo: pacote-atlas\ncaso: grafana:disco-cheio\n---\n# Y\n", 0).e.chamados, []);
});

test("linha do tempo: filtros por plataforma, chamado e busca; subpastas do mapa", async () => {
  const { m } = pacote();
  const r = rotasDoDiario(async () => m, qFalso as any);
  const tudo: any = (await r["/api/diario"](u("/api/diario"))).corpo;
  assert.equal(tudo.total, 3);
  assert.equal(tudo.vault, true);
  assert.equal((await r["/api/diario"](u("/api/diario?plataforma=atlas"))).corpo.total, 1);
  assert.equal((await r["/api/diario"](u("/api/diario?chamado=proj-1"))).corpo.total, 1);
  assert.equal((await r["/api/diario"](u("/api/diario?q=disco"))).corpo.total, 1);
});

test("nota: ../ ou absoluto dá 400; resolver acha nas subpastas; da-missao pelo registro; obsidian vem do mapa", async () => {
  const { m } = pacote();
  const r = rotasDoDiario(async () => m, qFalso as any);
  for (const c of ["../x.md", "/etc/passwd.md", "Sessoes/../../x.md"]) assert.equal((await r["/api/diario/nota"](u(`/api/diario/nota?caminho=${encodeURIComponent(c)}`))).status, 400, c);
  const n: any = await r["/api/diario/nota"](u("/api/diario/nota?caminho=Chamados%2FPROJ-1.md"));
  assert.equal(n.status, 200);
  assert.equal(n.corpo.pasta_vault, "notas");
  assert.deepEqual(n.corpo.obsidian, { vault: "meu" });
  assert.equal((await r["/api/diario/resolver"](u("/api/diario/resolver?nome=PROJ-1"))).corpo.caminho, "Chamados/PROJ-1.md");
  assert.equal((await r["/api/diario/resolver"](u("/api/diario/resolver?nome=../segredo"))).status, 404);
  assert.match((await r["/api/diario/da-missao"](u("/api/diario/da-missao?id=3"))).corpo.caminho, /^Sessoes\/.+ B\.md$/);
  assert.equal((await rotasDoDiario(async () => null, qFalso as any)["/api/diario"](u("/api/diario"))).status, 404);
  void resolverLink;
});

test("um diretório chamado x.md não derruba a linha do tempo; nota traz chamados e sistema", async () => {
  const { p, m } = pacote();
  mkdirSync(join(p, "notas", "Sessoes", "x.md"));
  const r = rotasDoDiario(async () => m, qFalso as any);
  assert.equal((await r["/api/diario"](u("/api/diario"))).status, 200);
  const n: any = await r["/api/diario/nota"](u("/api/diario/nota?caminho=Chamados%2FPROJ-1.md"));
  assert.equal(n.corpo.chamados, "Chamados");
  assert.ok("sistema" in n.corpo);
});
