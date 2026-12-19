import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { rotasDePacotes, unidadeDoCore } from "../src/core/config-pacotes.ts";
import { lerRegistro } from "../src/registro.ts";

function montar(instancia: { id: string; pasta: string } | null = null) {
  const base = mkdtempSync(join(tmpdir(), "cfg-pac-"));
  const a = join(base, "a"); mkdirSync(a);
  const registro = join(base, "pacotes.yaml");
  writeFileSync(registro, `pacotes:\n  - { id: cliente-a, nome: A, pasta: ${a}, banco: atlas_cliente_a, porta_core: 8789, porta_web: 8788 }\n`);
  const chamadas: string[][] = [];
  const mudancas: string[] = [];
  const rotas = rotasDePacotes({
    registro, segredos: base, home: join(base, "home-de-mentira"), raizAtlas: join(base, "atlas"),
    instancia: instancia as any, systemctl: async (a) => { chamadas.push(a); return "ActiveState=active"; },
    registrar: async (r) => { mudancas.push(r); }, portaLivre: () => true,
  });
  return { base, a, registro, chamadas, mudancas, rotas };
}
const chamar = (r: any, chave: string, corpo: any = {}, params: any = {}) => r[chave](new URL("http://x/"), corpo, params);

test("sugerir: pasta hostil volta 400 com o motivo; pasta boa traz o pacote e a sugestão", async () => {
  const m = montar();
  const ruim = await chamar(m.rotas, "POST /config/pacotes/sugerir", { pasta: join(m.a, "sub-que-nao-existe") });
  assert.equal(ruim.status, 400);
  const dentro = join(m.a, "dentro"); mkdirSync(dentro);
  assert.equal((await chamar(m.rotas, "POST /config/pacotes/sugerir", { pasta: dentro })).status, 400);
  const boa = join(m.base, "Cliente B"); mkdirSync(boa);
  const r: any = await chamar(m.rotas, "POST /config/pacotes/sugerir", { pasta: boa });
  assert.equal(r.status, 200);
  assert.equal(r.corpo.pacote.id, "cliente-b");
  assert.equal(r.corpo.pacote.porta_web, 8808);
  assert.ok(Array.isArray(r.corpo.sugestao.avisos));
});

test("registrar grava o registro e o pacote.yaml; arquivo existente sem substituir volta 409", async () => {
  const m = montar();
  const b = join(m.base, "b"); mkdirSync(b);
  const r: any = await chamar(m.rotas, "POST /config/pacotes", { pasta: b, nome: "Cliente B", yaml: "nome: Cliente B\nclis: []\n" });
  assert.equal(r.status, 201);
  assert.deepEqual(lerRegistro(m.registro).map((p) => p.id), ["cliente-a", "b"]);
  assert.equal(readFileSync(join(b, ".atlas", "pacote.yaml"), "utf8"), "nome: Cliente B\nclis: []\n");
  assert.equal(m.mudancas.length, 1);
  const c = join(m.base, "c"); mkdirSync(join(c, ".atlas"), { recursive: true });
  writeFileSync(join(c, ".atlas", "pacote.yaml"), "nome: velho\n");
  assert.equal((await chamar(m.rotas, "POST /config/pacotes", { pasta: c, nome: "C", yaml: "nome: C\n" })).status, 409);
  assert.equal(lerRegistro(m.registro).length, 2, "nada registrado no 409");
  assert.equal((await chamar(m.rotas, "POST /config/pacotes", { pasta: join(m.base, "d"), nome: "D", yaml: "- lista" })).status, 400);
});

test("ativar chama o provisionador do pacote certo; id desconhecido volta 404", async () => {
  const m = montar();
  const r = await chamar(m.rotas, "POST /config/pacotes/:id/ativar", {}, { id: "cliente-a" });
  assert.equal(r.status, 202);
  assert.deepEqual(m.chamadas.at(-1), ["start", "--no-block", "atlas-provisionar@cliente-a.service"]);
  assert.equal((await chamar(m.rotas, "POST /config/pacotes/:id/ativar", {}, { id: "x;rm" })).status, 404);
});

test("listar traz estado da instância e do provisionamento", async () => {
  const m = montar();
  writeFileSync(join(m.base, "provisionar-cliente-a.json"), JSON.stringify({ passo: "no ar", ok: true }));
  const r: any = await chamar(m.rotas, "GET /config/pacotes");
  assert.equal(r.corpo.pacotes[0].estado, "active");
  assert.equal(r.corpo.pacotes[0].provisionamento.passo, "no ar");
});

test("editar este pacote preserva integracoes e campos desconhecidos", async () => {
  const m = montar();
  mkdirSync(join(m.a, ".atlas"));
  writeFileSync(join(m.a, ".atlas", "pacote.yaml"), "nome: A\nintegracoes:\n  jira:\n    leitura: [x]\noutro: 1\n");
  const rotas = montar({ id: "cliente-a", pasta: m.a }).rotas;
  const r = await chamar(rotas, "POST /config/pacote", { nome: "A novo", descricao: "d", clis: ["glab", "kubectl"] });
  assert.equal(r.status, 200);
  const d = parseYaml(readFileSync(join(m.a, ".atlas", "pacote.yaml"), "utf8"));
  assert.deepEqual(d, { nome: "A novo", descricao: "d", clis: ["glab", "kubectl"], integracoes: { jira: { leitura: ["x"] } }, outro: 1 });
  assert.equal((await chamar(rotas, "POST /config/pacote", { nome: "x", clis: ["/bin/sh"] })).status, 400);
  assert.deepEqual((await chamar(rotas, "GET /config/pacote") as any).corpo, { nome: "A novo", descricao: "d", clis: ["glab", "kubectl"] });
  assert.equal((await chamar(montar().rotas, "POST /config/pacote", { nome: "x", clis: [] })).status, 400, "fora de instância");
});

test("reiniciar em instância usa a unit do pacote", () => {
  assert.equal(unidadeDoCore({ id: "cliente-a" }), "atlas-core@cliente-a.service");
  assert.equal(unidadeDoCore(null), "atlas-core.service");
  void existsSync;
});

test("com a entrada instalada (entrada.env), o pacote novo nasce atrás dela; sem ela, como antes", async () => {
  const sem = montar();
  const b1 = join(sem.base, "Cliente C"); mkdirSync(b1);
  const r1: any = await chamar(sem.rotas, "POST /config/pacotes", { pasta: b1, nome: "C", yaml: "nome: C\n" });
  assert.equal(r1.status, 201);
  assert.equal(lerRegistro(sem.registro).find((p) => p.id === "cliente-c")?.atras_da_entrada ?? false, false);
  const com = montar();
  writeFileSync(join(com.base, "entrada.env"), "ATLAS_ENTRADA_ORIGEM=http://localhost:8780\n");
  const b2 = join(com.base, "Cliente D"); mkdirSync(b2);
  const r2: any = await chamar(com.rotas, "POST /config/pacotes", { pasta: b2, nome: "D", yaml: "nome: D\n" });
  assert.equal(r2.status, 201);
  assert.equal(lerRegistro(com.registro).find((p) => p.id === "cliente-d")?.atras_da_entrada, true);
  assert.equal(r2.corpo.pacote.atras_da_entrada, true);
});
