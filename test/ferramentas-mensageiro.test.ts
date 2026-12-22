/** The Mensageiro tools agents receive, with fakes. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ferramentasDoMensageiro, type DepsFerramentasMensageiro } from "../src/mcp/ferramentas-mensageiro.ts";

const regs: any[] = [
  { id: "loja", nome: "Loja", mensageiro: { manda_para: ["infra"], recebe_de: [] } },
  { id: "infra", nome: "Infra", mensageiro: { manda_para: [], recebe_de: ["loja"] } },
];
function montar(o: { aprova?: boolean; origem?: string; podeEscrever?: boolean } = {}) {
  const cartoes: any[] = [], idas: any[] = [], respostas: string[] = [];
  const d: DepsFerramentasMensageiro = {
    pacote: "loja", missao: 7, origemDaMissao: o.origem ?? "operador", registro: () => regs, podeEscrever: async () => o.podeEscrever ?? true,
    confirmar: async (resumo, p) => { cartoes.push([resumo, p]); return { aprovada: o.aprova ?? true, observacao: o.aprova === false ? "agora não" : null, id: 12, conta: "ana" }; },
    registrarIda: async (p) => { idas.push(p); return 40 + idas.length; },
    chaveAnterior: async (id, destino) => id === 41 && destino === "infra" ? "0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f" : null,
    listar: async () => [{ id: 41, destino_nome: "Infra", estado: "respondido", texto: "crie o banco", resposta: "feito", motivo_retorno: null, pai: null }],
    responder: async (t) => { respostas.push(t); return true; },
  };
  return { f: ferramentasDoMensageiro(d), cartoes, idas, respostas };
}

test("which tools: a normal mission asks; a mission opened by the Mensageiro only answers (no new request on its own)", () => {
  assert.deepEqual(Object.keys(montar().f).sort(), ["atlas_pedidos_a_pacotes", "atlas_pedir_a_pacote"]);
  assert.deepEqual(Object.keys(montar({ origem: "mensageiro" }).f), ["atlas_responder_pedido"]);
});

test("asking: card 1 with the full text; approved, goes to the outbox and the tool does not wait for the reply", async () => {
  const { f, cartoes, idas } = montar();
  const r = await f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "Crie um banco para a loja.", motivo: "lançamento" });
  assert.deepEqual(cartoes[0], ["Mandar este pedido ao pacote Infra (infra)?", { destino: "infra", destino_nome: "Infra", texto: "Crie um banco para a loja.", motivo: "lançamento", continua: null }]);
  assert.match(idas[0].chave, /^[0-9a-f-]{36}$/);
  assert.deepEqual([idas[0].destino, idas[0].conta, idas[0].aprovacao, idas[0].pai], ["infra", "ana", 12, null]);
  assert.match(r, /pedido 41/i); assert.match(r, /não espera a resposta/);
});

test("asking: a closed path, bad text or a denied card send nothing", async () => {
  const fechado = montar();
  assert.match(await fechado.f.atlas_pedir_a_pacote({ pacote: "outro", pedido: "x" }), /não manda/);
  assert.match(await fechado.f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "a\u202eb" }), /invisíveis/);
  assert.equal(fechado.cartoes.length, 0);
  const negado = montar({ aprova: false });
  assert.match(await negado.f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "x" }), /não confirmou: agora não/);
  assert.equal(negado.idas.length, 0);
});

test("a follow-up links to the previous request to the same package, always through its own card", async () => {
  const { f, idas, cartoes } = montar();
  await f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "E o usuário?", continua: 41 });
  assert.equal(idas[0].pai, "0b7e3f2a-6f1c-4a55-9d2e-1c2b3a4d5e6f");
  assert.equal(cartoes[0][1].continua, 41);
  assert.match(await montar().f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "x", continua: 99 }), /pedido 99/);
});

test("answering: the fixed shape; a secret is refused and the agent is told where to point instead", async () => {
  const { f, respostas } = montar({ origem: "mensageiro" });
  assert.match(await f.atlas_responder_pedido({ feito: "Criei o banco.", precisa_fazer: ["Peça a senha ao admin."], como_conferir: "psql", limites: "" }), /uma pessoa deste pacote confere/);
  assert.match(respostas[0], /^## O que foi feito\nCriei o banco\.\n\n## O que vocês precisam fazer\n1\. Peça a senha ao admin\./);
  assert.match(await f.atlas_responder_pedido({ feito: "senha: Tr0ub4dor&3xyz", precisa_fazer: [], como_conferir: "", limites: "" }), /segredo/);
  assert.equal(respostas.length, 1);
});

test("the tool refuses a reason with invisible characters or a secret, and a request with a secret", async () => {
  const { f, cartoes } = montar();
  assert.match(await f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "crie o banco", motivo: "ok\u{e0041}" }), /invis/);
  assert.match(await f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "a senha é: senha=Xk9mP2qLz7", motivo: "x" }), /segredo/);
  assert.match(await f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "crie o banco", motivo: "token ghp_" + "a".repeat(36) }), /segredo/);
  assert.equal(cartoes.length, 0);
});

test("a read-only mission, or one in its plan phase, cannot ask another package (like write actions)", async () => {
  const { f, cartoes, idas } = montar({ podeEscrever: false });
  assert.match(await f.atlas_pedir_a_pacote({ pacote: "infra", pedido: "crie o banco" }), /só de leitura|plano/);
  assert.deepEqual([cartoes.length, idas.length], [0, 0]);
  assert.match(await f.atlas_pedidos_a_pacotes({}), /pedido 41/);   // listing what was asked is still fine
});
