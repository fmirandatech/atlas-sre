import { test } from "node:test";
import assert from "node:assert/strict";
import { montarTrilha, paraCsv, textoEntrePacotes } from "../src/core/trilha.ts";

const ev = (id: number, tipo: string, agente: string | null, dados: any, extra: any = {}) => ({ id, missao_id: 4, em: `2026-12-17T10:00:0${id}Z`, tipo, agente, dados, conta: null, ...extra });

test("liga comando ao resultado pelo id; classifica; edição traz a diferença", () => {
  const t = montarTrilha([
    ev(1, "ferramenta", "atlas", { id: "a", nome: "Bash", entrada: { command: "pnpm test", description: "testes" } }),
    ev(2, "ferramenta", "atlas", { id: "b", nome: "Read", entrada: { file_path: "/p/x.ts" } }),
    ev(3, "resultado", "atlas", { id: "b", resumo: "conteúdo", erro: false }),
    ev(4, "resultado", "atlas", { id: "a", resumo: "2 falharam", erro: true }),
    ev(5, "ferramenta", "atlas", { id: "c", nome: "Edit", entrada: { file_path: "/p/x.ts", old_string: "a", new_string: "b" } }),
    ev(6, "aprovacao", "atlas", { id: 9, estado: "pendente", ferramenta: "Edit", resumo: "Claude quer editar x.ts" }),
    ev(7, "aprovacao", "operador", { id: 9, estado: "aprovada-sempre", ferramenta: "Edit", resumo: "Claude quer editar x.ts" }, { conta: "ana" }),
    ev(8, "texto", "atlas", { texto: "pensando" }),
    ev(9, "intervencao", "operador", { texto: "continue" }, { conta: "ana" }),
  ]);
  assert.deepEqual(t.map((x) => x.tipo), ["comando", "leitura", "edicao", "permissao", "operador"]);
  assert.equal(t[0].detalhe, "pnpm test");
  assert.deepEqual(t[0].resultado, { resumo: "2 falharam", erro: true });
  assert.equal(t[1].resultado?.resumo, "conteúdo");
  assert.match(t[2].diferenca!, /^-a$/m);
  assert.match(t[3].detalhe, /aprovada-sempre/);
  assert.equal(t[3].conta, "ana");
  assert.equal(t[4].detalhe, "continue");
});

test("eventos antigos sem id: o resultado vai para a ferramenta anterior do mesmo agente", () => {
  const t = montarTrilha([
    ev(1, "ferramenta", "atlas", { nome: "repo_arquivo", entrada: { caminho: "package.json" } }),
    ev(2, "ferramenta", "sub", { nome: "Grep", entrada: { pattern: "taxa" } }),
    ev(3, "resultado", "sub", { resumo: "3 achados" }),
    ev(4, "resultado", "atlas", { resumo: "{...}" }),
  ]);
  assert.equal(t[0].tipo, "ferramenta"); assert.equal(t[0].resultado?.resumo, "{...}");
  assert.equal(t[1].tipo, "busca"); assert.equal(t[1].detalhe, "taxa"); assert.equal(t[1].resultado?.resumo, "3 achados");
});

test("CSV: cabeçalho e aspas/quebras escapadas", () => {
  const csv = paraCsv([{ em: "t", missao_id: 4, agente: "atlas", conta: null, tipo: "comando", ferramenta: "Bash", detalhe: 'echo "oi"\nls', resultado: { resumo: "a,b", erro: false } } as any]);
  const [cab, linha] = csv.split("\r\n");
  assert.equal(cab, "em,missao,agente,conta,tipo,ferramenta,detalhe,resultado,erro");
  assert.equal(linha, 't,4,atlas,,comando,Bash,"echo ""oi""\nls","a,b",nao');
});

test("data do banco (Date) vira ISO na trilha", () => {
  const [i] = montarTrilha([{ id: 1, missao_id: 1, em: new Date("2026-12-17T10:00:00Z"), tipo: "intervencao", agente: "operador", dados: { texto: "x" } }]);
  assert.equal(i.em, "2026-12-17T10:00:00.000Z");
});

test("pedido entre pacotes aparece na trilha dos dois lados, com a conta de quem aprovou", () => {
  const [enviado, recebido] = montarTrilha([
    ev(1, "pedido", "atlas-mcp", { sentido: "enviado", pacote: "loja", pacote_nome: "Loja", agente: "revisor", agente_nome: "Revisor", modo: "plano", modo_nome: "planeja", missao: 7, link: "http://localhost:8780/loja/#missao-7", aprovacao: 12 }, { conta: "ana" }),
    ev(2, "pedido", null, { sentido: "recebido", origem: { tipo: "outro-pacote", pacote: "atlas", pacote_nome: "Atlas", missao: 3 }, agente: "revisor", agente_nome: "Revisor", modo: "plano", modo_nome: "planeja", aprovacao: 12 }, { conta: "ana" }),
  ]);
  assert.equal(enviado.tipo, "pedido"); assert.equal(enviado.conta, "ana");
  assert.equal(enviado.detalhe, "abriu a missão 7 no pacote Loja (loja), para Revisor (@revisor), no modo: planeja; aprovação 12");
  assert.equal(recebido.detalhe, "aberta a pedido do pacote Atlas (atlas), missão 3, para Revisor (@revisor), no modo: planeja; aprovação 12");
});

test("a frase do pedido entre pacotes pode vir do vocabulário da tela", () => {
  const frase = (chave: string, v: Record<string, unknown>) => `${chave}|${v.missao ?? v.origem_pacote}|${v.agente}`;
  assert.equal(textoEntrePacotes({ sentido: "enviado", pacote: "loja", agente: "revisor", missao: 7, aprovacao: 1 }, frase), "trilha.pedido.enviado|7|revisor");
  assert.equal(textoEntrePacotes({ sentido: "recebido", origem: { tipo: "terminal", terminal: "t", conta: "ana" }, agente: "revisor", aprovacao: 1 }, frase).split("|")[0], "trilha.pedido.terminal");
});
