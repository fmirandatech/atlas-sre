import { test } from "node:test";
import assert from "node:assert/strict";
import { faixaDaLargura, atalhosDaBarra, colunasPara, clampPopover, CORTES, tecladoAberto, consumirEsc, alturaDeReferencia } from "../ui/src/layout-logica.ts";

test("faixaDaLargura: cada corte começa a faixa seguinte", () => {
  assert.equal(faixaDaLargura(0), "tel");
  assert.equal(faixaDaLargura(390), "tel");
  assert.equal(faixaDaLargura(599), "tel");
  assert.equal(faixaDaLargura(600), "tab");
  assert.equal(faixaDaLargura(1023), "tab");
  assert.equal(faixaDaLargura(1180), "tab", "iPad deitado fica no layout de tablet");
  assert.equal(faixaDaLargura(1200), "mesa");
  assert.equal(faixaDaLargura(1440), "mesa");
  assert.equal(faixaDaLargura(1919), "mesa");
  assert.equal(faixaDaLargura(1920), "larga");
  assert.equal(faixaDaLargura(2559), "larga");
  assert.equal(faixaDaLargura(2560), "ultra");
  assert.equal(faixaDaLargura(3440), "ultra");
  assert.deepEqual(Object.values(CORTES), [600, 1200, 1920, 2560]);
});

const EST = [
  { id: "ponte" }, { id: "frota", requer: "frota" }, { id: "missoes" }, { id: "tripulacao" },
  { id: "alertas", requer: "alertas" }, { id: "esteira", requer: "esteira" }, { id: "trilha" }, { id: "configuracao" },
];
const ids = (l: Array<{ id: string }>) => l.map((e) => e.id);

test("atalhosDaBarra: Ponte, Missões, Tripulação e Alertas quando há alertas", () => {
  const r = atalhosDaBarra(EST, ["frota", "alertas", "esteira"]);
  assert.deepEqual(ids(r.fixos), ["ponte", "missoes", "tripulacao", "alertas"]);
  assert.deepEqual(ids(r.mais), ["frota", "esteira", "trilha", "configuracao"]);
});

test("atalhosDaBarra: sem o recurso, o atalho cede a vaga à próxima estação liberada", () => {
  const r = atalhosDaBarra(EST, ["esteira"]);
  assert.deepEqual(ids(r.fixos), ["ponte", "missoes", "tripulacao", "esteira"]);
  assert.deepEqual(ids(r.mais), ["trilha", "configuracao"]);
  assert.ok(!ids(r.mais).includes("frota"), "estação sem recurso não aparece em lugar nenhum");
});

test("atalhosDaBarra: o mais nunca fica vazio", () => {
  const poucas = [{ id: "ponte" }, { id: "missoes" }, { id: "tripulacao" }];
  const r = atalhosDaBarra(poucas, []);
  assert.deepEqual(ids(r.fixos), ["ponte", "missoes", "tripulacao"]);
  assert.ok(r.mais.length > 0);
  assert.deepEqual(ids(r.mais), ["ponte", "missoes", "tripulacao"]);
  const quatro = [{ id: "ponte" }, { id: "missoes" }, { id: "tripulacao" }, { id: "trilha" }];
  assert.ok(atalhosDaBarra(quatro, []).mais.length > 0);
});

test("atalhosDaBarra: preserva os objetos de entrada", () => {
  const est = [{ id: "ponte", nome: "Ponte", cor: "x" }];
  const r = atalhosDaBarra(est, []);
  assert.equal(r.fixos[0], est[0]);
});

test("colunasPara: quantas colunas de largura mínima cabem, entre 1 e o máximo", () => {
  assert.equal(colunasPara(390, 300, 4), 1);
  assert.equal(colunasPara(200, 300, 4), 1);
  assert.equal(colunasPara(0, 300, 4), 1);
  assert.equal(colunasPara(820, 360, 4), 2);
  assert.equal(colunasPara(1440, 360, 4), 4);
  assert.equal(colunasPara(3440, 360, 4), 4);
  assert.equal(colunasPara(3440, 360, 12), 9);
  assert.equal(colunasPara(730, 360, 4, 10), 2);
  assert.equal(colunasPara(729, 360, 4, 10), 1);
});

test("clampPopover: dentro da tela, nada muda", () => {
  assert.deepEqual(clampPopover({ left: 100, top: 50, width: 200, height: 100 }, { width: 1440, height: 900 }),
    { left: 100, top: 50, maxWidth: 1424, maxHeight: 884 });
});

test("clampPopover: passou da borda direita ou de baixo, volta para dentro com margem", () => {
  const r = clampPopover({ left: 300, top: 700, width: 200, height: 300 }, { width: 390, height: 844 });
  assert.equal(r.left, 390 - 8 - 200);
  assert.equal(r.top, 844 - 8 - 300);
});

test("clampPopover: passou da borda esquerda ou de cima, encosta na margem", () => {
  const r = clampPopover({ left: -40, top: -10, width: 100, height: 100 }, { width: 390, height: 844 });
  assert.equal(r.left, 8);
  assert.equal(r.top, 8);
});

test("clampPopover: maior que a tela, ocupa a largura útil e limita o tamanho", () => {
  const r = clampPopover({ left: 50, top: 20, width: 500, height: 2000 }, { width: 390, height: 844 }, 12);
  assert.equal(r.left, 12);
  assert.equal(r.top, 20, "fica embaixo do botão que o abriu");
  assert.equal(r.maxWidth, 366);
  assert.equal(r.maxHeight, 812, "e encolhe até a borda de baixo");
});

test("teclado do celular aberto: a área visível encolheu mais de um quarto da janela", () => {
  assert.equal(tecladoAberto(844, 844), false);
  assert.equal(tecladoAberto(780, 844), false, "barra de endereço do navegador não conta");
  assert.equal(tecladoAberto(500, 844), true);
  assert.equal(tecladoAberto(0, 0), false);
});

test("Esc que fecha uma camada (popover, folha) não segue para a página: não interrompe a missão", () => {
  const ev = (key: string) => { const e = { key, parado: false, prevenido: false, stopPropagation() { this.parado = true; }, preventDefault() { this.prevenido = true; } }; return e; };
  const esc = ev("Escape");
  assert.equal(consumirEsc(esc), true);
  assert.ok(esc.parado && esc.prevenido);
  const outra = ev("Enter");
  assert.equal(consumirEsc(outra), false);
  assert.ok(!outra.parado && !outra.prevenido);
});

test("Android (a janela encolhe junto com o teclado): compara com a maior altura vista na mesma largura", () => {
  let r = alturaDeReferencia(null, 390, 780);
  assert.deepEqual(r, { largura: 390, altura: 780 });
  r = alturaDeReferencia(r, 390, 420);            // teclado abriu: a janela e a área visível encolheram juntas
  assert.equal(r.altura, 780);
  assert.equal(tecladoAberto(420, r.altura), true);
  r = alturaDeReferencia(r, 844, 360);            // girou o celular: outra largura, a referência recomeça
  assert.deepEqual(r, { largura: 844, altura: 360 });
  assert.equal(tecladoAberto(360, r.altura), false);
});

test("popover alto num celular deitado: fica embaixo do botão e encolhe, em vez de subir por cima dele", () => {
  const p = clampPopover({ left: 10, top: 60, width: 200, height: 900 }, { width: 800, height: 400 });
  assert.equal(p.top, 60);
  assert.equal(p.maxHeight, 400 - 8 - 60);
  // Sem espaço útil embaixo (menos de 160 px), ele sobe como antes.
  const q = clampPopover({ left: 10, top: 300, width: 200, height: 900 }, { width: 800, height: 400 });
  assert.equal(q.top, 8);
});

test("noFim: perto do fim acompanha a conversa; quem subiu para ler não é puxado", async () => {
  const { noFim } = await import("../ui/src/layout-logica.ts");
  assert.equal(noFim({ scrollTop: 265, scrollHeight: 833, clientHeight: 568 }), true);
  assert.equal(noFim({ scrollTop: 230, scrollHeight: 833, clientHeight: 568 }), true);
  assert.equal(noFim({ scrollTop: 99, scrollHeight: 833, clientHeight: 568 }), false);
  assert.equal(noFim({ scrollTop: 0, scrollHeight: 500, clientHeight: 568 }), true);
});

test("acompanhaConversa: duas mensagens juntas não soltam a conversa do fim; só subir solta, e voltar ao fim prende", async () => {
  const { acompanhaConversa } = await import("../ui/src/layout-logica.ts");
  const tela = (scrollTop: number, scrollHeight: number) => ({ scrollTop, scrollHeight, clientHeight: 500 });
  // Rolou até o fim (top 500) e, antes de o evento chegar, o conteúdo cresceu: não foi a pessoa que saiu do fim.
  assert.equal(acompanhaConversa(true, 400, tela(500, 1400)), true);
  assert.equal(acompanhaConversa(true, 900, tela(600, 1400)), false, "subiu para ler");
  assert.equal(acompanhaConversa(false, 600, tela(700, 1400)), false, "desceu um pouco, ainda longe do fim");
  assert.equal(acompanhaConversa(false, 700, tela(900, 1400)), true, "voltou ao fim");
});
