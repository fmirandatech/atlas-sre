/*
 * Reaplica o último tema escolhido antes do primeiro desenho, para a Ponte não piscar ao abrir.
 * Roda bloqueando, no <head>, antes do resto. Só lê o que ui/src/tema.ts guardou (variáveis CSS e
 * atributos data-* de um tema já validado) e, mesmo assim, só escreve na raiz o que reconhece:
 * variável de nome conhecido com valor no formato esperado (cor em hex, fonte da lista, medida),
 * atributo conhecido com valor da lista. As listas daqui são conferidas contra ui/src/tema.ts e
 * src/temas/tema.ts por test/temas-revisao.test.ts.
 */
(function () {
  try {
    // Atrás da entrada, contas diferentes usam a mesma origem: o tema guardado só vale para a conta que o
    // deixou (ui/src/temas-carregar.ts grava atlas.tema.conta). De outra conta, fica o tema do index.html.
    var meta = document.querySelector('meta[name="atlas-conta"]');
    if (meta && meta.content !== localStorage.getItem("atlas.tema.conta")) return;
    var g = JSON.parse(localStorage.getItem("atlas.tema.aplicado") || "null");
    if (!g || typeof g !== "object") return;
    var raiz = document.documentElement;
    var tem = Object.prototype.hasOwnProperty;

    var CORES = ["--casco", "--painel", "--painel-2", "--linha", "--texto", "--texto-fraco", "--frota", "--missao", "--saude",
      "--alerta", "--comms", "--ok", "--aguardo", "--producao", "--nao-producao", "--sobre-cor", "--campo", "--sombra", "--brilho",
      "--informacao", "--agente-1", "--agente-2", "--agente-3", "--agente-4", "--agente-5", "--agente-6", "--agente-7", "--agente-8"];
    var FONTES = ['"Saira Condensed", "Arial Narrow", sans-serif', '"Manrope Variable", system-ui, sans-serif',
      '"JetBrains Mono", ui-monospace, monospace', 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"];
    function variavelValida(k, val) {
      if (typeof val !== "string") return false;
      if (CORES.indexOf(k) >= 0) return /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(val);
      if (k === "--rotulo" || k === "--dado") return FONTES.indexOf(val) >= 0;
      if (k === "--raio") return /^\d{1,2}(?:\.\d{1,6})?px$/.test(val);
      if (k === "--movimento-intensidade") return /^(?:0|1|0?\.\d{1,17})$/.test(val);
      return false;
    }

    var ATRIBUTOS = {
      "data-moldura": ["reta", "cotovelo"],
      "data-transicao": ["nenhuma", "suave", "varredura"],
      "data-relogio": ["comum", "bordo"],
      "data-caixa-rotulos": ["normal", "alta"],
      "data-movimento": ["nenhum", "estrelas", "nebulosa"],
      "data-entrada-paineis": ["sim", "nao"],
    };
    function atributoValido(n, val) {
      if (typeof val !== "string") return false;
      if (n === "data-tema") return val.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(val);
      return tem.call(ATRIBUTOS, n) && ATRIBUTOS[n].indexOf(val) >= 0;
    }

    var v = g.variaveis || {};
    for (var k in v) if (tem.call(v, k) && variavelValida(k, v[k])) raiz.style.setProperty(k, v[k]);
    var a = g.atributos || {};
    var nomes = ["data-tema"].concat(Object.keys(ATRIBUTOS));
    for (var i = 0; i < nomes.length; i++) if (tem.call(a, nomes[i]) && atributoValido(nomes[i], a[nomes[i]])) raiz.setAttribute(nomes[i], a[nomes[i]]);
  } catch (e) { /* sem armazenamento ou guardado estragado: fica o tema inicial do index.html */ }
})();
