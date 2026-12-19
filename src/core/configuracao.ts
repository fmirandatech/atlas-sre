/**
 * atlas.config.yaml: as escolhas de produto de uma instalação do Atlas.
 *  - operador: quem aprova no portão (aparece nos prompts e nas mensagens);
 *  - pacotes: quais pacotes carregar: um id (packs/<id>) ou { id, pasta } (pacote numa pasta de trabalho,
 *    carregado de <pasta>/.atlas/legado); lista vazia = modo demonstração;
 *  - motores: motor padrão e qual modelo atende cada perfil (rapido | forte | maximo);
 *  - missoes: quantas rodam ao mesmo tempo, teto de custo e de turnos (trava contra loop).
 *
 * Segredos não moram aqui (ficam em ~/.config/atlas/secrets.env). Caminho do arquivo:
 * ATLAS_CONFIG, ou atlas.config.yaml na raiz. ATLAS_PACOTES (separado por vírgula,
 * vazio = nenhum) sobrescreve a lista de pacotes numa execução pontual.
 */
import { readFileSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { PADRAO_AUTOMATICO, validarAutomatico, type ConfigAutomatico } from "./autonomia.ts";
import { join } from "node:path";
import { homedir } from "node:os";
import { parse as parseYaml, parseDocument, Document } from "yaml";
import { ROOT, INSTANCIA } from "../config.ts";

/** Um pacote da instalação: só o id (packs/<id> no repositório) ou o id e a pasta de trabalho dele. */
export interface PacoteRegistrado { id: string; pasta?: string }

export type Perfil = "rapido" | "forte" | "maximo";

export interface ConfigAtlas {
  operador: string;
  pacotes: PacoteRegistrado[];
  motores: {
    padrao: string;
    claude: { perfis: Record<Perfil, string> };
    proprio: { perfis: Partial<Record<Perfil, string>> };
  };
  missoes: { simultaneas: number; teto_usd: number; max_turnos: number };
  /** Seção livre do pacote (fontes do inventário, kubeconfigs, ssh config): o núcleo só repassa. */
  inventario: Record<string, any>;
  /** Onde o operador assume a sessão de uma missão (ver assumir.ts). */
  assumir: Record<string, any>;
  /** Portão: aprovação automática fora de produção (ver autonomia.ts). */
  portao: { automatico: ConfigAutomatico };
  /** Esteira: análise por IA das falhas de pipeline (1ª vez de cada assinatura) e os tetos de custo. */
  esteira: { ia_automatica: boolean; teto_diario_usd: number; teto_por_analise_usd: number };
}

export const PADRAO: ConfigAtlas = {
  operador: "o operador",
  pacotes: [],
  motores: {
    padrao: "claude",
    claude: { perfis: { rapido: "haiku", forte: "sonnet", maximo: "opus" } },
    proprio: { perfis: {} },
  },
  missoes: { simultaneas: 2, teto_usd: 3, max_turnos: 60 },
  inventario: {},
  assumir: {},
  portao: { automatico: PADRAO_AUTOMATICO },
  esteira: { ia_automatica: true, teto_diario_usd: 1, teto_por_analise_usd: 0.15 },
};

/** Valida a seção esteira (tela ou arquivo). Pura, testada. */
export function validarEsteira(b: any): ConfigAtlas["esteira"] {
  const n = (v: any, padrao: number, min: number, max: number, nome: string) => {
    const x = v === undefined || v === null || v === "" ? padrao : Number(v);
    if (!Number.isFinite(x) || x < min || x > max) throw new Error(`${nome}: entre ${min} e ${max}`);
    return Math.round(x * 100) / 100;
  };
  const teto_por_analise_usd = n(b?.teto_por_analise_usd, PADRAO.esteira.teto_por_analise_usd, 0.02, 2, "teto por análise (US$)");
  const teto_diario_usd = n(b?.teto_diario_usd, PADRAO.esteira.teto_diario_usd, 0, 50, "teto diário (US$)");
  return { ia_automatica: b?.ia_automatica !== false, teto_diario_usd, teto_por_analise_usd };
}

/** "id" ou { id, pasta } do atlas.config.yaml; "~" no começo da pasta vira a home. */
function registroDoPacote(x: any): PacoteRegistrado {
  if (x && typeof x === "object") {
    const pasta = typeof x.pasta === "string" && x.pasta.trim() ? x.pasta.trim().replace(/^~(?=\/|$)/, homedir()) : undefined;
    return pasta ? { id: String(x.id), pasta } : { id: String(x.id) };
  }
  return { id: String(x) };
}

/** Junta o arquivo com o padrão, campo a campo. Função pura, testada. */
export function mesclar(bruto: any, env: Record<string, string | undefined> = {}): ConfigAtlas {
  const b = bruto && typeof bruto === "object" ? bruto : {};
  const pacotesEnv = env.ATLAS_PACOTES;
  const pacotes: PacoteRegistrado[] = pacotesEnv !== undefined
    ? pacotesEnv.split(",").map((s) => s.trim()).filter(Boolean).map((id) => ({ id }))
    : Array.isArray(b.pacotes) ? b.pacotes.map(registroDoPacote) : PADRAO.pacotes;
  for (const p of pacotes) if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(p.id)) throw new Error(`nome de pacote inválido em atlas.config.yaml: ${p.id}`);
  const m = b.motores ?? {};
  const proprioEnv = Object.fromEntries((["rapido", "forte", "maximo"] as Perfil[])
    .map((p) => [p, env[`ATLAS_PROPRIO_MODELO_${p.toUpperCase()}`]]).filter(([, v]) => v));
  return {
    operador: String(env.ATLAS_OPERADOR || b.operador || PADRAO.operador),
    pacotes,
    motores: {
      padrao: String(env.ATLAS_MOTOR_PADRAO ?? m.padrao ?? PADRAO.motores.padrao),
      claude: { perfis: { ...PADRAO.motores.claude.perfis, ...(m.claude?.perfis ?? {}) } },
      proprio: { perfis: { ...(m.proprio?.perfis ?? {}), ...proprioEnv } },
    },
    missoes: {
      simultaneas: Number(env.ATLAS_MISSOES_SIMULTANEAS ?? b.missoes?.simultaneas ?? PADRAO.missoes.simultaneas),
      teto_usd: Number(b.missoes?.teto_usd ?? PADRAO.missoes.teto_usd),
      max_turnos: Number(b.missoes?.max_turnos ?? PADRAO.missoes.max_turnos),
    },
    inventario: b.inventario && typeof b.inventario === "object" ? b.inventario : {},
    assumir: b.assumir && typeof b.assumir === "object" ? b.assumir : {},
    esteira: (() => { try { return validarEsteira(b.esteira ?? {}); } catch { return PADRAO.esteira; } })(),
    portao: { automatico: b.portao?.automatico ? (() => { try { return validarAutomatico(b.portao.automatico); } catch { return PADRAO_AUTOMATICO; } })() : PADRAO_AUTOMATICO },
  };
}

// Instância de pacote: o SEU arquivo (a política do portão, o inventário e os motores não são comuns).
export const CAMINHO_CONFIG = process.env.ATLAS_CONFIG
  || (INSTANCIA ? join(homedir(), ".config", "atlas", `atlas.config-${INSTANCIA.id}.yaml`) : join(ROOT, "atlas.config.yaml"));

export function lerConfiguracao(caminho = CAMINHO_CONFIG): ConfigAtlas {
  const bruto = existsSync(caminho) ? parseYaml(readFileSync(caminho, "utf8")) : {};
  const c = mesclar(bruto, process.env);
  // Instância de pacote: só o pacote dela, da pasta do registro.
  if (INSTANCIA) c.pacotes = [{ id: INSTANCIA.id, pasta: INSTANCIA.pasta }];
  return c;
}

export const atlasConfig = lerConfiguracao();

/**
 * Grava uma seção do atlas.config.yaml preservando comentários e a ordem do resto
 * (API Document do yaml). Escrita atômica. Quem chama já validou o valor.
 */
export function gravarSecao(chave: string, valor: unknown, caminho = CAMINHO_CONFIG): void {
  const doc = existsSync(caminho) ? parseDocument(readFileSync(caminho, "utf8")) : new Document({});
  // Desce até cada folha: só o valor que mudou é trocado, e os comentários e o formato
  // (inclusive mapas em linha "{ a: 1 }") do resto ficam como estão.
  const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const aplicar = (caminho: string[], v: unknown) => {
    const atual = doc.getIn(caminho, false) as any;
    const ehMapa = (x: unknown) => x && typeof x === "object" && !Array.isArray(x);
    if (ehMapa(v) && atual && typeof atual === "object" && "items" in atual && !Array.isArray((atual as any).toJSON?.())) {
      const existentes = (atual.items as any[]).map((it) => String(it.key?.value ?? it.key));
      for (const k of existentes) if (!(k in (v as object))) doc.deleteIn([...caminho, k]);
      for (const [k, x] of Object.entries(v as object)) aplicar([...caminho, k], x);
      return;
    }
    const js = atual && typeof atual === "object" && "toJSON" in atual ? atual.toJSON() : atual;
    if (atual !== undefined && igual(js, v)) return;
    doc.setIn(caminho, ehMapa(v) || Array.isArray(v) ? doc.createNode(v) : v);
  };
  aplicar([chave], valor);
  const tmp = `${caminho}.tmp-${process.pid}`;
  writeFileSync(tmp, String(doc));
  renameSync(tmp, caminho);
}
