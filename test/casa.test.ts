import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarCasa } from "../src/casa.ts";
import { lerRegistro } from "../src/registro.ts";
import { lerPapel } from "../src/core/agentes.ts";

test("criarCasa: pasta com CLAUDE.md, pacote.yaml e o Imediato; registro do pacote atlas atrás da entrada", () => {
  const base = mkdtempSync(join(tmpdir(), "casa-"));
  const registro = join(base, "pacotes.yaml"), pasta = join(base, "share", "atlas", "casa");
  // O nome do agente da casa vem do tema da instalação (aqui fixo, para não depender desta máquina).
  const p = criarCasa({ registro, pastaCasa: pasta, portaLivre: () => true, nomeDoAgente: "Imediato" });
  assert.equal(p.id, "atlas");
  assert.equal(p.atras_da_entrada, true);
  assert.match(readFileSync(join(pasta, "CLAUDE.md"), "utf8"), /sala de controle/);
  const im = lerPapel("imediato", readFileSync(join(pasta, ".atlas", "agentes", "imediato.md"), "utf8"));
  assert.equal(im?.cargo, "Imediato do Atlas");
  assert.equal(im?.nome, "Imediato");
  for (const arq of ["CLAUDE.md", ".atlas/pacote.yaml", ".atlas/agentes/imediato.md"]) assert.doesNotMatch(readFileSync(join(pasta, arq), "utf8"), /\{\{/, arq);
  assert.deepEqual(lerRegistro(registro).map((r) => r.id), ["atlas"]);
  // idempotente: não duplica nem sobrescreve o que o operador mudou
  writeFileSync(join(pasta, "CLAUDE.md"), "meu texto");
  const q = criarCasa({ registro, pastaCasa: pasta, portaLivre: () => true });
  assert.equal(q.id, "atlas");
  assert.equal(lerRegistro(registro).length, 1);
  assert.equal(readFileSync(join(pasta, "CLAUDE.md"), "utf8"), "meu texto");
  assert.ok(existsSync(join(pasta, ".atlas", "pacote.yaml")));
});

test("criarCasa: no tema padrão o agente da casa se apresenta como Copiloto (o id continua imediato)", async () => {
  const { nomeDoAgenteDaCasa } = await import("../src/temas/agente-casa.ts");
  assert.equal(nomeDoAgenteDaCasa("padrao"), "Copiloto");
  assert.equal(nomeDoAgenteDaCasa("console"), "Imediato");
  const base = mkdtempSync(join(tmpdir(), "casa-"));
  const pasta = join(base, "casa");
  criarCasa({ registro: join(base, "pacotes.yaml"), pastaCasa: pasta, portaLivre: () => true, nomeDoAgente: nomeDoAgenteDaCasa("padrao") });
  const im = lerPapel("imediato", readFileSync(join(pasta, ".atlas", "agentes", "imediato.md"), "utf8"));
  assert.equal(im?.id, "imediato");
  assert.equal(im?.cargo, "Copiloto do Atlas");
  assert.match(readFileSync(join(pasta, "CLAUDE.md"), "utf8"), /conversa com o \*\*Copiloto\*\*/);
});
