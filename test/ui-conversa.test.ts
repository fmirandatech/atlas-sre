import { test } from "node:test";
import assert from "node:assert/strict";
import { montarConversa, deveEnviar, tetoDaCaixa } from "../ui/src/conversa-logica.ts";

const ev = (id: number, tipo: string, agente: string | null, dados: any) => ({ id: String(id), missao_id: "1", em: `2026-12-17T10:00:${String(id).padStart(2, "0")}Z`, tipo, agente, dados });

test("conversa: pedido, textos juntos, ferramenta com resultado, permissão, intervenção e aviso", () => {
  const c = montarConversa([
    ev(1, "estado", null, { para: "rodando" }),
    ev(2, "texto", "imediato", { texto: "Olá!" }),
    ev(3, "texto", "imediato", { texto: "Vou olhar." }),
    ev(4, "ferramenta", "imediato", { id: "t1", nome: "Bash", entrada: { command: "ls" } }),
    ev(5, "resultado", "imediato", { id: "t1", resumo: "a b", erro: false }),
    ev(6, "aprovacao", "imediato", { id: 9, estado: "pendente", ferramenta: "Bash", resumo: "quer rodar" }),
    ev(7, "aprovacao", "operador", { id: 9, estado: "aprovada", ferramenta: "Bash", resumo: "quer rodar" }),
    ev(8, "intervencao", "operador", { texto: "continue", anexos: [{ nome: "p.png" }] }),
    ev(9, "texto", "imediato", { texto: "Pronto." }),
    ev(10, "estado", null, { de: "rodando", para: "falhou", motivo: "teto" }),
  ] as any, { pedido: "faça x", mostrarPedido: true });
  assert.deepEqual(c.map((i) => i.tipo), ["operador", "agente", "ferramenta", "permissao", "operador", "agente", "aviso"]);
  assert.equal(c[0].texto, "faça x");
  assert.equal(c[1].texto, "Olá!\n\nVou olhar.");
  assert.equal(c[2].nome, "Bash"); assert.equal(c[2].detalhe, "ls"); assert.equal(c[2].resultado?.resumo, "a b");
  assert.equal(c[3].aprovacao, 9); assert.equal(c[3].estado, "aprovada");
  assert.deepEqual(c[4].anexos, [{ nome: "p.png" }]);
  assert.equal(c[5].ultima, true);
  assert.match(c[6].texto!, /falhou/);
});

test("pedido escondido nas boas-vindas; subagente vira linha; Read e Edit com detalhe", () => {
  const c = montarConversa([
    ev(1, "subagente", "lider", { nome: "pesquisa", fase: "inicio", tarefa: "achar" }),
    ev(2, "ferramenta", "lider", { id: "a", nome: "Read", entrada: { file_path: "/p/x.ts" } }),
    ev(3, "ferramenta", "lider", { id: "b", nome: "Edit", entrada: { file_path: "/p/x.ts", old_string: "a", new_string: "b" } }),
  ] as any, { pedido: "instrução interna", mostrarPedido: false });
  assert.deepEqual(c.map((i) => i.tipo), ["subagente", "ferramenta", "ferramenta"]);
  assert.equal(c[1].detalhe, "/p/x.ts");
  assert.match(c[2].diferenca!, /^\+b$/m);
});

test("deveEnviar: no mouse e teclado, Enter envia e Shift+Enter quebra a linha", () => {
  assert.equal(deveEnviar("Enter", {}, false), true);
  assert.equal(deveEnviar("Enter", { shift: true }, false), false);
  assert.equal(deveEnviar("a", {}, false), false);
  assert.equal(deveEnviar("Enter", { ctrl: true }, false), true);
});

test("deveEnviar: no toque, Enter quebra a linha; Ctrl ou Cmd+Enter de um teclado físico envia", () => {
  assert.equal(deveEnviar("Enter", {}, true), false);
  assert.equal(deveEnviar("Enter", { shift: true }, true), false);
  assert.equal(deveEnviar("Enter", { ctrl: true }, true), true);
  assert.equal(deveEnviar("Enter", { meta: true }, true), true);
});

test("deveEnviar: nunca envia no meio da composição (acentos, teclado asiático)", () => {
  assert.equal(deveEnviar("Enter", { compondo: true }, false), false);
  assert.equal(deveEnviar("Enter", { compondo: true, ctrl: true }, true), false);
});

test("tetoDaCaixa: 40% da altura visível, com piso para não sumir com o teclado aberto", () => {
  assert.equal(tetoDaCaixa(900), 360);
  assert.equal(tetoDaCaixa(400), 160);
  assert.equal(tetoDaCaixa(150), 96);
  assert.equal(tetoDaCaixa(0), 96);
  assert.equal(tetoDaCaixa(Number.NaN), 96);
});

test("composição do teclado: Safari confirma o acento com Enter de keyCode 229 e isComposing falso; não envia", async () => {
  const { estaCompondo, deveEnviar } = await import("../ui/src/conversa-logica.ts");
  assert.equal(estaCompondo(false, 229), true);
  assert.equal(estaCompondo(true, 13), true);
  assert.equal(estaCompondo(false, 13), false);
  assert.equal(deveEnviar("Enter", { shift: false, ctrl: false, meta: false, compondo: estaCompondo(false, 229) }, false), false);
});

test("permissão que valeu só na missão: o alcance chega com a decisão, depois do pedido, e fica na linha", async () => {
  const { montarConversa } = await import("../ui/src/conversa-logica.ts");
  const ev = (id: number, dados: any) => ({ id, em: "2026-01-01T00:00:00Z", tipo: "aprovacao", agente: "atlas", dados });
  const [linha] = montarConversa([ev(1, { id: 4, estado: "pendente", resumo: "quer editar" }), ev(2, { id: 4, estado: "aprovada-sempre", alcance: "missao" })] as any, { pedido: "", mostrarPedido: false, anexosPedido: [] } as any);
  assert.equal(linha.estado, "aprovada-sempre");
  assert.equal(linha.alcance, "missao");
});
