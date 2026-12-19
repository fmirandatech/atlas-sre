/**
 * Tema do Atlas: o tipo, o validador único do tema.yaml e a resolução da herança (base).
 * Puro: não depende de navegador nem de Node. O servidor (temas do usuário em
 * ~/.config/atlas/temas/) e a interface (temas embutidos em ui/src/temas/) usam este mesmo módulo.
 *
 * Um tema é só declarativo: cada valor é conferido contra uma lista fechada (cor em hex, fonte da
 * lista embutida, forma entre as variantes do núcleo, número na faixa, texto puro com limite).
 * Qualquer valor fora disso recusa o tema inteiro, com o campo e o motivo.
 * Sem dependência: a leitura do YAML fica em ler-yaml.ts, para não pesar no pacote da interface.
 */
/** Qual tema vale quando ninguém escolheu (nem a conta, nem a instalação). */
export const TEMA_INICIAL = "padrao";

/** O tema de quem não declara base: as chaves que um tema omite vêm dele. */
export const TEMA_RAIZ = "padrao";

/** Única versão do formato que o núcleo conhece. */
export const FORMATO = 1;

/** Tamanho máximo do tema.yaml, em caracteres. */
export const LIMITE_ARQUIVO = 64 * 1024;
export const LIMITE_VOCABULARIO = 160;   // caracteres por frase
export const LIMITE_CHAVES_VOCABULARIO = 400;

/**
 * Chaves de cor: lista fechada, é o contrato público. As 15 primeiras vêm do desenho; as demais
 * cobrem papéis que a tela já usava (texto sobre fundo colorido, fundo de campo, véu, brilho,
 * azul de informação e a paleta dos brasões dos agentes).
 */
export const CHAVES_COR = [
  "fundo", "painel", "painel-2", "linha", "texto", "texto-fraco", "acento",
  "missao", "saude", "alerta", "comunicacao", "ok", "aguardo", "producao", "nao-producao",
  "sobre-cor", "campo", "sombra", "brilho", "informacao",
  "agente-1", "agente-2", "agente-3", "agente-4", "agente-5", "agente-6", "agente-7", "agente-8",
] as const;
export type ChaveCor = (typeof CHAVES_COR)[number];

/** Fontes que o Atlas embute (ou que vêm do sistema). O tema escolhe pelo nome curto. */
export const FONTES: Record<string, string> = {
  "saira-condensed": '"Saira Condensed", "Arial Narrow", sans-serif',
  "manrope": '"Manrope Variable", system-ui, sans-serif',
  "jetbrains-mono": '"JetBrains Mono", ui-monospace, monospace',
  "sistema": 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  "sistema-mono": "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};

export const OPCOES = {
  moldura: ["reta", "cotovelo"],
  transicao: ["nenhuma", "suave", "varredura"],
  relogio: ["comum", "bordo"],
  "caixa-rotulos": ["normal", "alta"],
  fundo: ["nenhum", "estrelas", "nebulosa"],
  som: ["desligado", "ligado"],
  icones: ["linha", "console"],
} as const;

export const FAIXA_RAIO = [0, 24] as const;

export interface Tema {
  id: string;
  nome: string;
  descricao: string;
  autor: string;
  formato: number;
  base: string | null;
  cores: Record<ChaveCor, string>;
  fontes: { rotulo: string; dado: string };
  formas: {
    moldura: (typeof OPCOES.moldura)[number];
    raio: number;
    transicao: (typeof OPCOES.transicao)[number];
    relogio: (typeof OPCOES.relogio)[number];
    caixaRotulos: (typeof OPCOES)["caixa-rotulos"][number];
  };
  movimento: { fundo: (typeof OPCOES.fundo)[number]; intensidade: number; entradaPaineis: boolean };
  som: { deInicio: (typeof OPCOES.som)[number] };
  icones: (typeof OPCOES.icones)[number];
  /** Só as frases que o tema (ou a base dele) sobrepõe; o resto vem do catálogo base da interface. */
  vocabulario: Record<string, string>;
}

export interface Problema { campo: string; motivo: string }
export type Resultado =
  | { ok: true; tema: Tema; avisos: Problema[] }
  | { ok: false; erros: Problema[]; avisos: Problema[] };

export interface OpcoesValidar {
  /** Nome da pasta do tema: o id tem de ser igual. */
  idEsperado?: string;
  /** Temas embutidos já resolvidos, por id: são as bases possíveis. */
  embutidos?: Record<string, Tema>;
  /** Tema do usuário: não pode usar o id de um embutido. */
  doUsuario?: boolean;
  /** Chaves que o catálogo base conhece: chave de vocabulário fora dela vira aviso. */
  chavesVocabulario?: Iterable<string>;
}

const RE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RE_COR = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RE_CHAVE_VOCAB = /^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)+$/;
// Texto puro: sem controle, sem < e > (nunca vira HTML, mas também não parece que vira).
// Também fora: controle C1, separadores de linha e de parágrafo, caracteres invisíveis (largura zero),
// marcas e embutidos de direção do texto (que podem inverter o que se lê na tela) e o BOM.
const RE_TEXTO_PROIBIDO = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]/;

const CHAVES_TOPO = ["id", "nome", "descricao", "autor", "formato", "base", "cores", "fontes", "formas", "movimento", "som", "icones", "vocabulario"];
const CHAVES_FONTES = ["rotulo", "dado"];
const CHAVES_FORMAS = ["moldura", "raio", "transicao", "relogio", "caixa-rotulos"];
const CHAVES_MOVIMENTO = ["fundo", "intensidade", "entrada-paineis"];
const CHAVES_SOM = ["de-inicio"];

const objeto = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/**
 * Valida um tema já lido do YAML e resolve a herança. Recusa (ok: false) com todos os problemas
 * encontrados, cada um com o campo e o motivo; avisa (sem recusar) do contraste abaixo de AA.
 */
export function validarTema(dados: unknown, opcoes: OpcoesValidar = {}): Resultado {
  const erros: Problema[] = [];
  const avisos: Problema[] = [];
  const erro = (campo: string, motivo: string) => { erros.push({ campo, motivo }); };
  if (!objeto(dados)) return { ok: false, erros: [{ campo: "arquivo", motivo: "o tema precisa ser um mapa de chaves" }], avisos };

  const desconhecidas = (o: Record<string, unknown>, permitidas: readonly string[], prefixo: string) => {
    for (const k of Object.keys(o)) if (!permitidas.includes(k)) erro(prefixo + k, "chave desconhecida");
  };
  const texto = (v: unknown, campo: string, max: number, obrigatorio: boolean): string | undefined => {
    if (v === undefined || v === null) { if (obrigatorio) erro(campo, "obrigatório"); return undefined; }
    if (typeof v !== "string") { erro(campo, "precisa ser texto"); return undefined; }
    if (obrigatorio && !v.trim()) { erro(campo, "não pode ser vazio"); return undefined; }
    if (v.length > max) { erro(campo, `texto longo demais (limite de ${max} caracteres)`); return undefined; }
    if (RE_TEXTO_PROIBIDO.test(v)) { erro(campo, "só texto puro: sem quebra de linha, controle, caractere invisível ou de direção, < ou >"); return undefined; }
    return v;
  };
  const opcao = <T extends string>(v: unknown, campo: string, lista: readonly T[]): T | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "string" || !lista.includes(v as T)) { erro(campo, `precisa ser uma destas: ${lista.join(", ")}`); return undefined; }
    return v as T;
  };
  const numero = (v: unknown, campo: string, min: number, max: number): number | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "number" || !Number.isFinite(v)) { erro(campo, "precisa ser um número"); return undefined; }
    if (v < min || v > max) { erro(campo, `fora da faixa (${min} a ${max})`); return undefined; }
    return v;
  };
  const secao = (v: unknown, campo: string, permitidas: readonly string[]): Record<string, unknown> => {
    if (v === undefined) return {};
    if (!objeto(v)) { erro(campo, "precisa ser um mapa de chaves"); return {}; }
    desconhecidas(v, permitidas, `${campo}.`);
    return v;
  };

  desconhecidas(dados, CHAVES_TOPO, "");

  // Identidade.
  let id: string | undefined;
  if (typeof dados.id !== "string") erro("id", dados.id === undefined ? "obrigatório" : "precisa ser texto");
  else if (dados.id.length > 40 || !RE_ID.test(dados.id)) erro("id", "só letras minúsculas, números e hífen (até 40)");
  else id = dados.id;
  if (id && opcoes.idEsperado !== undefined && id !== opcoes.idEsperado) erro("id", `precisa ser igual ao nome da pasta (${opcoes.idEsperado})`);
  if (id && opcoes.doUsuario && opcoes.embutidos && Object.hasOwn(opcoes.embutidos, id)) erro("id", "já é o id de um tema embutido");
  const nome = texto(dados.nome, "nome", 40, true);
  const descricao = texto(dados.descricao, "descricao", 200, false) ?? "";
  const autor = texto(dados.autor, "autor", 60, false) ?? "";
  if (dados.formato === undefined) erro("formato", "obrigatório");
  else if (dados.formato !== FORMATO) erro("formato", `formato desconhecido (o núcleo conhece o ${FORMATO})`);

  // Base: um tema embutido já resolvido.
  let base: Tema | null = null;
  let baseId: string | null = null;
  if (dados.base !== undefined) {
    if (typeof dados.base !== "string" || !RE_ID.test(dados.base)) erro("base", "precisa ser o id de um tema embutido");
    else if (dados.base === id) erro("base", "um tema não pode herdar de si mesmo");
    else if (!opcoes.embutidos || !Object.hasOwn(opcoes.embutidos, dados.base)) erro("base", `tema embutido desconhecido: ${dados.base}`);
    else { baseId = dados.base; base = opcoes.embutidos[dados.base]; }
  } else if (id !== TEMA_RAIZ && opcoes.embutidos && Object.hasOwn(opcoes.embutidos, TEMA_RAIZ)) {
    base = opcoes.embutidos[TEMA_RAIZ];
  }

  // Cores.
  const cores: Partial<Record<ChaveCor, string>> = {};
  const secCores = secao(dados.cores, "cores", CHAVES_COR);
  for (const k of CHAVES_COR) {
    const v = secCores[k];
    if (v === undefined) continue;
    if (typeof v !== "string" || !RE_COR.test(v)) erro(`cores.${k}`, "cor só em #rgb, #rrggbb ou #rrggbbaa");
    else cores[k] = v.toLowerCase();
  }

  // Fontes.
  const secFontes = secao(dados.fontes, "fontes", CHAVES_FONTES);
  const fontes: Partial<Tema["fontes"]> = {};
  for (const k of CHAVES_FONTES as Array<keyof Tema["fontes"]>) {
    const v = secFontes[k];
    if (v === undefined) continue;
    if (typeof v !== "string" || !Object.hasOwn(FONTES, v)) erro(`fontes.${k}`, `fonte fora da lista embutida: ${Object.keys(FONTES).join(", ")}`);
    else fontes[k] = v;
  }

  // Formas.
  const secFormas = secao(dados.formas, "formas", CHAVES_FORMAS);
  const formas: Partial<Tema["formas"]> = {
    moldura: opcao(secFormas.moldura, "formas.moldura", OPCOES.moldura),
    raio: numero(secFormas.raio, "formas.raio", FAIXA_RAIO[0], FAIXA_RAIO[1]),
    transicao: opcao(secFormas.transicao, "formas.transicao", OPCOES.transicao),
    relogio: opcao(secFormas.relogio, "formas.relogio", OPCOES.relogio),
    caixaRotulos: opcao(secFormas["caixa-rotulos"], "formas.caixa-rotulos", OPCOES["caixa-rotulos"]),
  };

  // Movimento e som.
  const secMov = secao(dados.movimento, "movimento", CHAVES_MOVIMENTO);
  const entrada = secMov["entrada-paineis"];
  if (entrada !== undefined && typeof entrada !== "boolean") erro("movimento.entrada-paineis", "precisa ser true ou false");
  const movimento: Partial<Tema["movimento"]> = {
    fundo: opcao(secMov.fundo, "movimento.fundo", OPCOES.fundo),
    intensidade: numero(secMov.intensidade, "movimento.intensidade", 0, 1),
    entradaPaineis: typeof entrada === "boolean" ? entrada : undefined,
  };
  const secSom = secao(dados.som, "som", CHAVES_SOM);
  const deInicio = opcao(secSom["de-inicio"], "som.de-inicio", OPCOES.som);
  const icones = opcao(dados.icones, "icones", OPCOES.icones);

  // Vocabulário: frases inteiras por chave, texto puro, com limite.
  const vocabulario: Record<string, string> = {};
  if (dados.vocabulario !== undefined) {
    if (!objeto(dados.vocabulario)) erro("vocabulario", "precisa ser um mapa de chaves");
    else {
      const chaves = Object.keys(dados.vocabulario);
      if (chaves.length > LIMITE_CHAVES_VOCABULARIO) erro("vocabulario", `chaves demais (limite de ${LIMITE_CHAVES_VOCABULARIO})`);
      else {
        const conhecidas = opcoes.chavesVocabulario ? new Set(opcoes.chavesVocabulario) : null;
        for (const k of chaves) {
          const campo = `vocabulario.${k}`;
          if (!RE_CHAVE_VOCAB.test(k) || k.length > 80) { erro(campo, "chave inválida (partes em minúsculas separadas por ponto, ex.: estacao.ponte)"); continue; }
          const v = texto(dados.vocabulario[k], campo, LIMITE_VOCABULARIO, true);
          if (v === undefined) continue;
          if (/[{}]/.test(v.replace(/\{[a-z][a-z0-9-]*\}/g, ""))) { erro(campo, "chave solta: variável só como {nome}"); continue; }
          if (conhecidas && !conhecidas.has(k)) avisos.push({ campo, motivo: "chave que o catálogo não conhece: não aparece em lugar nenhum" });
          vocabulario[k] = v;
        }
      }
    }
  }

  if (erros.length) return { ok: false, erros, avisos };

  // Herança: o que o tema não declara vem da base (ou do tema raiz). O tema raiz é completo.
  const faltando: string[] = [];
  const pega = <T>(campo: string, proprio: T | undefined, daBase: T | undefined): T => {
    if (proprio !== undefined) return proprio;
    if (daBase === undefined) faltando.push(campo);
    return daBase as T;
  };
  const coresFinais = {} as Record<ChaveCor, string>;
  for (const k of CHAVES_COR) coresFinais[k] = pega(`cores.${k}`, cores[k], base?.cores[k]);
  const tema: Tema = {
    id: id!, nome: nome!, descricao, autor, formato: FORMATO, base: baseId,
    cores: coresFinais,
    fontes: { rotulo: pega("fontes.rotulo", fontes.rotulo, base?.fontes.rotulo), dado: pega("fontes.dado", fontes.dado, base?.fontes.dado) },
    formas: {
      moldura: pega("formas.moldura", formas.moldura, base?.formas.moldura),
      raio: pega("formas.raio", formas.raio, base?.formas.raio),
      transicao: pega("formas.transicao", formas.transicao, base?.formas.transicao),
      relogio: pega("formas.relogio", formas.relogio, base?.formas.relogio),
      caixaRotulos: pega("formas.caixa-rotulos", formas.caixaRotulos, base?.formas.caixaRotulos),
    },
    movimento: {
      fundo: pega("movimento.fundo", movimento.fundo, base?.movimento.fundo),
      intensidade: pega("movimento.intensidade", movimento.intensidade, base?.movimento.intensidade),
      entradaPaineis: pega("movimento.entrada-paineis", movimento.entradaPaineis, base?.movimento.entradaPaineis),
    },
    som: { deInicio: pega("som.de-inicio", deInicio, base?.som.deInicio) },
    icones: pega("icones", icones, base?.icones),
    vocabulario: { ...(base?.vocabulario ?? {}), ...vocabulario },
  };
  if (faltando.length) {
    return { ok: false, erros: faltando.map((campo) => ({ campo, motivo: "obrigatório (o tema não tem base de onde herdar)" })), avisos };
  }

  // Contraste (WCAG AA, 4,5:1 para texto normal): avisa, não recusa.
  for (const fundo of ["fundo", "painel"] as const) {
    const r = contraste(tema.cores.texto, tema.cores[fundo]);
    if (r < 4.5) avisos.push({ campo: `cores.texto`, motivo: `contraste com ${fundo} de ${r.toFixed(2)}:1, abaixo do AA (4,5:1)` });
  }
  return { ok: true, tema, avisos };
}

/**
 * Resolve os temas embutidos (já lidos do YAML), na ordem certa: o tema raiz primeiro, depois os
 * que não têm base, depois os que herdam. Devolve os aceitos e os recusados com o motivo.
 */
export function resolverEmbutidos(lidos: Record<string, unknown>, chavesVocabulario?: Iterable<string>): { temas: Record<string, Tema>; recusados: Record<string, Problema[]>; avisos: Record<string, Problema[]> } {
  const temas: Record<string, Tema> = {};
  const recusados: Record<string, Problema[]> = {};
  const avisos: Record<string, Problema[]> = {};
  const baseDe = (d: unknown) => (objeto(d) && typeof d.base === "string" ? d.base : null);
  const ordem = Object.keys(lidos).sort((a, b) => {
    const peso = (id: string) => (id === TEMA_RAIZ ? 0 : baseDe(lidos[id]) ? 2 : 1);
    return peso(a) - peso(b) || a.localeCompare(b);
  });
  for (const id of ordem) {
    const r = validarTema(lidos[id], { idEsperado: id, embutidos: temas, chavesVocabulario });
    if (r.avisos.length) avisos[id] = r.avisos;
    if (r.ok) temas[id] = r.tema; else recusados[id] = r.erros;
  }
  return { temas, recusados, avisos };
}

// ---- cores: utilidades puras ----------------------------------------------------------

/** #rgb, #rrggbb ou #rrggbbaa em [r, g, b, a] (0..255, a em 0..1). */
export function rgbDe(hex: string): [number, number, number, number] {
  let h = hex.replace(/^#/, "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
}

/** Mistura duas cores (p = parte da primeira, 0..1), em #rrggbb, como o color-mix do CSS em srgb. */
export function misturar(a: string, b: string, p: number): string {
  const [ra, ga, ba] = rgbDe(a), [rb, gb, bb] = rgbDe(b);
  const c = (x: number, y: number) => Math.round(x * p + y * (1 - p)).toString(16).padStart(2, "0");
  return `#${c(ra, rb)}${c(ga, gb)}${c(ba, bb)}`;
}

/** A cor com transparência, no formato rgba() que o canvas aceita. */
export function comAlfa(hex: string, alfa: number): string {
  const [r, g, b] = rgbDe(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alfa)).toFixed(3)})`;
}

/** Razão de contraste WCAG entre duas cores (1 a 21). */
export function contraste(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = rgbDe(hex).map((v, i) => (i < 3 ? v / 255 : v));
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl);
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
