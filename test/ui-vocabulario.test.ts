/**
 * Vocabulário por tema: nenhum termo de tema escrito direto em texto visível, toda chave usada
 * existe no catálogo e toda sobreposição de tema aponta para chave existente.
 *
 * Regra do "termo escrito direto" (o que conta como texto visível):
 *  - em ui/src (.ts/.tsx, menos vocabulario.ts e temas/) e em src/entrada/paginas/*.js: o
 *    conteúdo dos textos entre aspas e crases, e o texto solto do JSX (entre ">" e "<");
 *  - em src/entrada/paginas/*.html: o texto fora das marcas e os atributos title, placeholder,
 *    aria-label e alt.
 * Não contam (falsos positivos): comentários; texto entre aspas que é um token só em minúsculas
 * sem acento nem espaço (ids, rotas, nomes de arquivo e de API: "tripulacao", "#frota",
 * "/config/agentes"); e o termo colado a um caractere de identificador ou de endereço
 * (antes: # / = . - _ ? & @; depois: - _ = / ? &), como em "agente=imediato" ou "missao-12".
 * O texto com termo de tema mora no catálogo (ui/src/vocabulario.ts) e nos tema.yaml.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOGO_BASE } from "../ui/src/vocabulario.ts";
import { lerTemaYaml } from "../src/temas/ler-yaml.ts";
import { resolverEmbutidos } from "../src/temas/tema.ts";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const UI = join(RAIZ, "ui", "src");
const PAGINAS = join(RAIZ, "src", "entrada", "paginas");

/**
 * Os termos que mudam de tema para tema: os do Console de bordo e os do padrão que têm par nele
 * (Áreas/Estações, Central/Ponte, Equipe/Tripulação, Copiloto/Imediato, Infraestrutura/Frota).
 */
const TERMOS = /(?<![\p{L}\p{N}_])(pontes?|frotas?|tripula\p{L}*|imediatos?|di[aá]rios?|esta[cç](?:ão|ões|ao|oes)|astrometria|bordo|data estelar|transmiss\p{L}*|transmit\p{L}*|despach\p{L}*|naves?|copiloto|[aá]reas?|centra(?:l|is)|equipes?|infraestruturas?)(?!\p{L})/giu;
/**
 * Os mesmos termos do padrão no sentido de todo dia, que não são nome de área e não mudam com o
 * tema: a infraestrutura como assunto técnico e a equipe de pessoas (não a de agentes). Cada
 * trecho é exato: um texto novo com o termo volta a ser cobrado.
 */
const SENTIDO_COMUM = [
  "Mapa da infraestrutura:",           // resumo do mapa para leitor de tela: o que o mapa mostra
  "quebrada por infraestrutura",       // causa da falha de pipeline (Alertas)
  "parece de infraestrutura",          // pedido ao agente sobre a causa da falha (Esteira)
  "se é de infraestrutura",            // idem
  "cadastra a equipe",                 // as pessoas que usam o Atlas (login), não os agentes
];
const ANTES_IDENT = new Set(["#", "/", "=", ".", "-", "_", "?", "&", "@"]);
const DEPOIS_IDENT = new Set(["-", "_", "=", "/", "?", "&"]);

function termos(texto: string): string[] {
  const achados: string[] = [];
  for (const m of texto.matchAll(TERMOS)) {
    const antes = texto[m.index - 1] ?? "", depois = texto[m.index + m[0].length] ?? "";
    if (/\p{L}/u.test(antes) || ANTES_IDENT.has(antes) || DEPOIS_IDENT.has(depois)) continue;
    if (SENTIDO_COMUM.some((f) => { const k = texto.indexOf(f); return k >= 0 && m.index >= k && m.index < k + f.length; })) continue;
    achados.push(m[0]);
  }
  return achados;
}

/** Textos visíveis de um arquivo .ts/.tsx/.js: os literais (menos os tokens de código) e o texto solto do JSX. */
export function textosDoCodigo(entrada: string): string[] {
  // Nomes de classe CSS não são texto: saem antes da leitura.
  const fonte = entrada.replace(/className=(\{`(?:[^`$]|\$\{[^}`]*\})*`\}|"[^"]*")/g, "className={0}");
  const textos: string[] = [];
  let i = 0;
  const n = fonte.length;
  // Regex literal: "/" depois de um destes (ou no começo) abre uma expressão regular, não uma divisão.
  const abreRegex = (codigo: string) => /(^|[(,=:[!&|?{};+\-*%<>~^]|\breturn)\s*$/.test(codigo.slice(-40));
  const lerAspas = (q: string) => {
    let s = "";
    i++;
    while (i < n && fonte[i] !== q && fonte[i] !== "\n") { if (fonte[i] === "\\") { s += fonte[i + 1]; i += 2; } else s += fonte[i++]; }
    i++;
    return s;
  };
  // Lê código até o "}" que fecha (fim = "}") ou até o fim do arquivo; devolve o código sem textos.
  const lerCodigo = (fim: string | null): string => {
    let codigo = "", prof = 0;
    while (i < n) {
      const c = fonte[i], d = fonte[i + 1];
      if (fim && c === "}" && prof === 0) { i++; return codigo; }
      if (c === "/" && d === "/") { while (i < n && fonte[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { const f = fonte.indexOf("*/", i + 2); i = f < 0 ? n : f + 2; codigo += " "; continue; }
      if (c === "/" && abreRegex(codigo)) {
        i++;
        let classe = false;
        while (i < n && fonte[i] !== "\n") { const x = fonte[i]; if (x === "\\") { i += 2; continue; } if (x === "[") classe = true; else if (x === "]") classe = false; else if (x === "/" && !classe) break; i++; }
        i++;
        codigo += "/r/";
        continue;
      }
      if (c === '"' || c === "'") { textos.push(lerAspas(c)); codigo += '""'; continue; }
      if (c === "`") { textos.push(lerTemplate()); codigo += '""'; continue; }
      if (c === "{") prof++;
      else if (c === "}") prof--;
      codigo += c; i++;
    }
    return codigo;
  };
  // Template: as partes fixas viram um texto só; as expressões ${...} são código (com textos próprios).
  const lerTemplate = (): string => {
    let s = "";
    i++;
    while (i < n && fonte[i] !== "`") {
      if (fonte[i] === "\\") { s += fonte[i + 1]; i += 2; continue; }
      if (fonte[i] === "$" && fonte[i + 1] === "{") { i += 2; lerCodigo("}"); s += " "; continue; }
      s += fonte[i++];
    }
    i++;
    return s;
  };
  const codigo = lerCodigo(null);
  const visiveis = textos.filter((s) => !/^[a-z0-9_\-#/.?=&:*]*$/.test(s.trim()));
  // Texto solto do JSX: depois do ">" que fecha uma marca (colado a letra, aspas, "}" ou "/"; "a > b"
  // e "=>" ficam de fora) e antes de "<" ou "{", sem cara de código.
  for (const m of codigo.matchAll(/(?<=[\w"}\/<])>([^<>{};=&|[\]]+)(?=[<{])/g)) if (/\p{L}/u.test(m[1]) && !/^\s*[,;]|\n\s*[\w-]+:/.test(m[1])) visiveis.push(m[1]);
  return visiveis;
}

/** Textos visíveis de uma página HTML: o texto fora das marcas e os atributos que a pessoa lê. */
export function textosDoHtml(html: string): string[] {
  const limpo = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ");
  const textos: string[] = [];
  for (const m of limpo.matchAll(/\b(?:title|placeholder|aria-label|alt)="([^"]*)"/g)) textos.push(m[1]);
  for (const m of limpo.replace(/<[^>]*>/g, "\n").split("\n")) if (m.trim()) textos.push(m.trim());
  return textos;
}

function arquivos(dir: string, filtro: (nome: string) => boolean): string[] {
  const lista: string[] = [];
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) lista.push(...arquivos(p, filtro));
    else if (filtro(f.name)) lista.push(p);
  }
  return lista;
}

const DO_CODIGO = [
  ...arquivos(UI, (n) => /\.tsx?$/.test(n) && !n.endsWith(".d.ts")).filter((p) => !p.endsWith("vocabulario.ts") && !p.includes(`${join(UI, "temas")}`)),
  ...arquivos(PAGINAS, (n) => n.endsWith(".js")),
];
const DO_HTML = arquivos(PAGINAS, (n) => n.endsWith(".html"));

test("as regras do verificador: pega texto visível, deixa passar id, rota, comentário e identificador", () => {
  assert.deepEqual(termos("abrir a Ponte"), ["Ponte"]);
  assert.deepEqual(termos("Diário de bordo"), ["Diário", "bordo"]);
  assert.deepEqual(termos("#frota agente=imediato missao-1 /estacoes"), []);
  assert.deepEqual(termos("useTransmissao PacoteDaPonte"), []);
  const t = textosDoCodigo(`// a Ponte\nconst a = "tripulacao"; const b = <b title="a tripulação">despachar</b>; /* Frota */ x(\`#missoes?agente=\${id}\`);`);
  assert.deepEqual(t.flatMap(termos), ["tripulação", "despachar"]);
  assert.deepEqual(textosDoHtml(`<p title="a Ponte">ir para a Frota</p><script>var x = "Ponte"</script>`).flatMap(termos), ["Ponte", "Frota"]);
});

test("nenhum termo de tema escrito direto em texto visível da interface e das páginas da entrada", () => {
  const achados: string[] = [];
  for (const arq of DO_CODIGO) for (const s of textosDoCodigo(readFileSync(arq, "utf8"))) for (const termo of termos(s)) achados.push(`${relative(RAIZ, arq)}: "${termo}" em "${s.trim().slice(0, 90)}"`);
  for (const arq of DO_HTML) for (const s of textosDoHtml(readFileSync(arq, "utf8"))) for (const termo of termos(s)) achados.push(`${relative(RAIZ, arq)}: "${termo}" em "${s.trim().slice(0, 90)}"`);
  assert.deepEqual(achados, [], `use t("<chave>") e ponha a frase no catálogo:\n${achados.join("\n")}`);
});

test("toda chave usada existe no catálogo base (t ou vt, o nome de t onde a tela já tem uma variável t)", () => {
  const usadas = new Set<string>();
  for (const arq of [...DO_CODIGO, ...arquivos(join(RAIZ, "src", "entrada"), (n) => /\.(ts|js)$/.test(n))]) {
    const fonte = readFileSync(arq, "utf8");
    for (const m of fonte.matchAll(/\bv?t\(\s*"([a-z0-9.-]+)"/g)) usadas.add(m[1]);
  }
  for (const arq of DO_HTML) for (const m of readFileSync(arq, "utf8").matchAll(/\{\{([a-z0-9-]+(?:\.[a-z0-9-]+)+)\}\}/g)) usadas.add(m[1]);
  const faltam = [...usadas].filter((k) => !Object.hasOwn(CATALOGO_BASE, k));
  assert.deepEqual(faltam, []);
  assert.ok(usadas.size > 20, `poucas chaves achadas (${usadas.size}): o verificador está lendo os arquivos?`);
});

test("toda sobreposição de tema embutido aponta para chave do catálogo, e as frases seguem o padrão de chave", () => {
  const lidos: Record<string, unknown> = {};
  for (const id of readdirSync(join(UI, "temas"))) {
    const arq = join(UI, "temas", id, "tema.yaml");
    if (existsSync(arq)) lidos[id] = (lerTemaYaml(readFileSync(arq, "utf8")) as { dados: unknown }).dados;
  }
  for (const [id, dados] of Object.entries(lidos)) {
    const voc = (dados as { vocabulario?: Record<string, string> }).vocabulario ?? {};
    const soltas = Object.keys(voc).filter((k) => !Object.hasOwn(CATALOGO_BASE, k));
    assert.deepEqual(soltas, [], `tema ${id}`);
  }
  const { recusados } = resolverEmbutidos(lidos, Object.keys(CATALOGO_BASE));
  assert.deepEqual(recusados, {});
  for (const k of Object.keys(CATALOGO_BASE)) assert.match(k, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, k);
});

test("páginas da entrada: textos no tema pedido, queda para o padrão, marcadores trocados e escapados", async () => {
  const { textosDaEntrada, traduzirPagina } = await import("../src/entrada/vocabulario.ts");
  assert.equal(textosDaEntrada("console")["entrada.boas-vindas.concluir"], "Concluir e ir para a Ponte");
  assert.equal(textosDaEntrada("padrao")["entrada.boas-vindas.concluir"], "Concluir e ir para a Central");
  assert.equal(textosDaEntrada("nao-existe")["entrada.boas-vindas.concluir"], "Concluir e ir para a Central");
  assert.equal(textosDaEntrada(null)["papeis.outro.descricao"], CATALOGO_BASE["papeis.outro.descricao"]);
  // O servidor passa o tema já resolvido (com a herança).
  const proprio = { vocabulario: { "entrada.boas-vindas.concluir": "Ir para o painel" } } as any;
  assert.equal(textosDaEntrada(proprio)["entrada.boas-vindas.concluir"], "Ir para o painel");
  assert.ok(Object.keys(textosDaEntrada()).every((k) => k.startsWith("entrada.") || k.startsWith("papeis.") || k.startsWith("agente.")));

  const html = traduzirPagina(`<head>{{vocabulario}}</head><p>{{entrada.boas-vindas.voltar}}</p><i>{{entrada.nao-existe}}</i>`, { "entrada.boas-vindas.voltar": `a <b>"x"</b> & y`, "x.y": "</script><script>alert(1)</script>" });
  assert.match(html, /<p>a &lt;b&gt;&quot;x&quot;&lt;\/b&gt; &amp; y<\/p>/);
  assert.match(html, /<i>\{\{entrada\.nao-existe\}\}<\/i>/);
  const bloco = html.match(/<script type="application\/json" id="vocabulario">([\s\S]*?)<\/script>/)!;
  assert.doesNotMatch(bloco[1], /</);
  assert.equal(JSON.parse(bloco[1])["x.y"], "</script><script>alert(1)</script>");

  for (const arq of DO_HTML) {
    const pronta = traduzirPagina(readFileSync(arq, "utf8"), textosDaEntrada("console"));
    assert.doesNotMatch(pronta, /\{\{/, relative(RAIZ, arq));
  }
});

test("listas lidas na hora (painéis, papéis, abas) seguem o tema aplicado", async () => {
  const { definirVocabulario } = await import("../ui/src/vocabulario.ts");
  const { PAINEIS, PAPEIS } = await import("../ui/src/paineis.ts");
  const { ABAS } = await import("../ui/src/config-abas.ts");
  const nome = (id: string) => PAINEIS.find((p) => p.id === id)!.nome;
  definirVocabulario({});
  assert.equal(nome("frota"), "Infraestrutura");
  assert.equal(PAPEIS.find((p) => p.id === "outro")!.descricao, "o essencial: o que espera você e o que a equipe faz");
  definirVocabulario({ "paineis.frota.nome": "Frota", "configuracao.abas.estacoes": "Estações" });
  assert.equal(nome("frota"), "Frota");
  assert.equal(ABAS.find((a) => a.id === "estacoes")!.nome, "Estações");
  assert.equal({ ...PAINEIS.find((p) => p.id === "frota")! }.nome, "Frota");
  definirVocabulario({});
});

// ---- servidor ----------------------------------------------------------------------------

const SRC = join(RAIZ, "src");
/**
 * Textos do servidor (src/, menos as páginas da entrada, já cobertas acima) e os modelos da casa
 * (src/casa/*.md e .yaml, que viram as instruções do agente da casa): mensagens de erro, avisos,
 * notificações, descrições e respostas das ferramentas MCP. Valem as mesmas regras de falso
 * positivo; nos modelos .md e .yaml, o texto entre crases é código (nome de ferramenta, caminho).
 * Exceções, cada uma com o motivo (trecho exato; texto novo com o termo volta a ser cobrado):
 */
const EXCECOES_SERVIDOR: Array<[string, string]> = [
  ["equipe de agentes", "o jeito neutro de dizer tripulação/Equipe nos textos do servidor (serve aos dois temas)"],
  ["equipes de agentes", "idem, no plural"],
  ["Equipe de agentes", "idem, no começo da frase"],
  ["escolhe a equipe:", "a equipe que o papel escolhe (instrução do agente da casa, já neutra)"],
  ["mostra a equipe)", "idem"],
  ["já estavam na equipe", "idem, logo depois de \"equipe de agentes\" na mesma resposta"],
  ["infraestrutura (é com o DevOps)", "infraestrutura como assunto técnico (causa de falha), não a área"],
  ["se é infraestrutura ou aplicação", "idem (classe da falha de pipeline)"],
  ["provisionamento de infraestrutura", "idem (papel de um repositório)"],
  ["sobre essa infraestrutura", "idem (os hosts cadastrados)"],
  ["para a\ninfraestrutura cadastrada", "idem"],
  ["primeiros-passos, aguardando, iniciativas, missoes, transmissao, alertas, frota, astrometria", "ids dos painéis que o agente passa a atlas_montar_ponte: são código, não texto"],
  ["ex.: estacao.ponte", "exemplo de nome de chave do vocabulário no aviso do validador de tema"],
];
/** "diário" e "diario" contam como neutros no servidor: os dois temas chamam a área de diário (Diário, Diário de bordo). */
const NEUTROS_SERVIDOR = /^di[aá]rios?$/i;
/** SQL é código: nomes de coluna (ponte) não são texto. */
const SQL = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER)\b/;
const DO_SERVIDOR = arquivos(SRC, (n) => /\.ts$/.test(n)).filter((p) => !p.startsWith(PAGINAS));
const MODELOS_CASA = arquivos(join(SRC, "casa"), (n) => /\.(md|yaml)$/.test(n));

function termosDoServidor(s: string): string[] {
  if (SQL.test(s)) return [];
  let limpo = s;
  for (const [trecho] of EXCECOES_SERVIDOR) limpo = limpo.split(trecho).join(" ");
  return termos(limpo).filter((t) => !NEUTROS_SERVIDOR.test(t));
}

test("nenhum termo de tema nos textos do servidor e nos modelos do agente da casa", () => {
  const achados: string[] = [];
  for (const arq of DO_SERVIDOR) for (const s of textosDoCodigo(readFileSync(arq, "utf8"))) for (const termo of termosDoServidor(s)) achados.push(`${relative(RAIZ, arq)}: "${termo}" em "${s.trim().slice(0, 100)}"`);
  for (const arq of MODELOS_CASA) {
    const texto = readFileSync(arq, "utf8").replace(/`[^`\n]*`/g, " ");
    texto.split("\n").forEach((linha, i) => { for (const termo of termosDoServidor(linha)) achados.push(`${relative(RAIZ, arq)}:${i + 1}: "${termo}" em "${linha.trim().slice(0, 100)}"`); });
  }
  assert.deepEqual(achados, [], `frase neutra, ou o nome do agente da casa pelo vocabulário:\n${achados.join("\n")}`);
});
