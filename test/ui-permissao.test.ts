/** O cartão de permissão diz exatamente o que o "permitir sempre" faz, e por quanto tempo. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { opcaoSempre, teclasDoCartao } from "../ui/src/permissao-logica.ts";

const regra = { type: "addRules", behavior: "allow", rules: [{ toolName: "Bash", ruleContent: "npm test *" }, { toolName: "Read" }], destination: "localSettings" };
const edicoes = { type: "setMode", mode: "acceptEdits", destination: "session" };
const harness = (sugestoes: any[]) => ({ categoria: "harness", sugestoes });

test("regra de comando: gravada no pacote, e aparece como será gravada (pode ser mais ampla que o pedido)", () => {
  const s = opcaoSempre(harness([regra]))!;
  assert.equal(s.botao, "permitir sempre neste pacote");
  assert.equal(s.efeito, "libera Bash(npm test *) e Read");
  assert.match(s.alcance, /settings\.local\.json/);
});

test("edição: vale só na missão, e o botão diz isso", () => {
  const s = opcaoSempre(harness([edicoes]))!;
  assert.equal(s.botao, "aceitar edições nesta missão");
  assert.match(s.efeito, /todas as edições de arquivo/);
  assert.match(s.efeito, /\brm\b/, "o modo do Claude Code também libera comandos de arquivo, inclusive apagar");
  assert.match(s.alcance, /[Nn]ão fica gravado/);
  assert.doesNotMatch(s.alcance, /settings\.local/);
});

test("regra e pasta juntas: separa o que fica do que vale só na missão; tipo desconhecido não passa calado", () => {
  const s = opcaoSempre(harness([regra, { type: "addDirectories", directories: ["/a", "/b"], destination: "session" }]))!;
  assert.equal(s.efeito, "libera Bash(npm test *) e Read");
  assert.match(s.alcance, /Só nesta missão, também libera o acesso às pastas \/a e \/b/);
  assert.match(opcaoSempre(harness([{ type: "novidade", destination: "session" }]))!.efeito, /novidade/);
});

test("sem sugestão, ou num pedido do próprio Atlas, não há 'sempre'; a dica de teclas acompanha os botões", () => {
  assert.equal(opcaoSempre(harness([])), null);
  assert.equal(opcaoSempre({ categoria: "configuracao", sugestoes: [regra] }), null);
  assert.equal(teclasDoCartao(harness([regra])), "teclas: 1 permitir uma vez · 2 permitir sempre neste pacote · 3 negar");
  assert.equal(teclasDoCartao(harness([])), "teclas: 1 permitir uma vez · 3 negar");
  assert.equal(teclasDoCartao({ categoria: "configuracao" }), "teclas: 1 aprovar · 3 negar");
});
