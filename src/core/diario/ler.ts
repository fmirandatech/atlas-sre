/**
 * Diário de bordo: a pasta de Markdown do pacote lida pela Ponte, só leitura (porte do legado).
 *  - GET /api/diario            linha do tempo: sessões (Claude Code, Copilot, missões do Atlas) e as pastas extras;
 *  - GET /api/diario/nota       uma nota (caminho relativo ao diário, só .md);
 *  - GET /api/diario/da-missao  a nota de uma missão;
 *  - GET /api/diario/resolver   [[link]] -> caminho.
 * Cache por mtime: só o que mudou é relido.
 */
import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { RotaWeb } from "../pacote.ts";
import { caminhoSeguro, dataDeBordo, lerFrontmatter, secao } from "./formato.ts";
import { dentroDoDiario, type MapaDiario } from "./mapa.ts";

export interface EntradaDiario {
  caminho: string; titulo: string; plataforma: string; inicio: string | null; fim: string | null;
  chamados: string[]; missao: number | null; resumo: string; bordo: string | null; mtime: number;
}
type Q = (sql: string, p?: unknown[]) => Promise<any[]>;

const cache = new Map<string, { mtime: number; e: EntradaDiario; corpo: string }>();

function quando(meta: Record<string, any>, nome: string, mtime: number): string {
  const v = String(meta.inicio ?? "").trim() || nome.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || "";
  const m = v.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/);
  return m ? `${m[1]}T${m[2] ?? "00:00"}:00` : new Date(mtime).toISOString();
}

/**
 * O caso de uma nota do investigador ("<origem>:<chave>") entra nos chamados da entrada quando a
 * chave tem o formato de chave de chamado (LETRAS-123). Outras origens (um alerta, um host) não
 * entram. Pura.
 */
function chaveDoCaso(caso: unknown): string[] {
  if (typeof caso !== "string") return [];
  const chave = caso.slice(caso.lastIndexOf(":") + 1);
  return caso.includes(":") && /^[A-Z][A-Z0-9]{1,9}-\d{1,9}$/.test(chave) ? [chave] : [];
}

/** Entrada do diário a partir de uma nota. Pura. */
export function entradaDaNota(caminho: string, md: string, mtime: number): { e: EntradaDiario; corpo: string } {
  const { meta, corpo } = lerFrontmatter(md);
  const nome = caminho.split("/").pop()!.replace(/\.md$/, "");
  const ehPacote = meta.tipo === "pacote-atlas";
  const plataforma = ehPacote ? "investigador" : String(meta.plataforma || "claude-code");
  const titulo = String(meta.titulo || corpo.match(/^#\s+(.+)$/m)?.[1] || nome).trim();
  const inicio = quando(meta, nome, mtime);
  const chamados = Array.isArray(meta.chamados) ? meta.chamados : [];
  const resumoBruto = ehPacote ? (corpo.split(/^##\s/m)[1] ?? "").split("\n").slice(1).join(" ") : secao(corpo, "Resumo");
  const resumo = resumoBruto.replace(/\s+/g, " ").trim().slice(0, 400);
  return {
    e: {
      caminho, titulo: titulo === "(sem título)" ? nome : titulo, plataforma, inicio, fim: String(meta.fim || "") || null,
      chamados: [...chamados, ...(ehPacote ? chaveDoCaso(meta.caso) : [])],
      missao: meta.missao ? Number(meta.missao) : null, resumo, bordo: inicio ? dataDeBordo(inicio) : null, mtime,
    },
    corpo,
  };
}

export function listar(m: MapaDiario): Array<{ e: EntradaDiario; corpo: string }> {
  const out: Array<{ e: EntradaDiario; corpo: string }> = [];
  for (const p of [m.sessoes, ...m.leitura_extra]) {
    const dir = dentroDoDiario(m, p);
    if (!dir || !existsSync(dir) || lstatSync(dir).isSymbolicLink()) continue;
    for (const f of readdirSync(dir)) {
      if (!f.endsWith(".md")) continue;
      const caminho = `${p}/${f}`;
      const arq = join(dir, f);
      let mtime: number;
      try { const st = lstatSync(arq); if (st.isSymbolicLink() || !st.isFile()) continue; mtime = st.mtimeMs; } catch { continue; }
      const chave = `${m.raiz}|${caminho}`;
      const c = cache.get(chave);
      if (c && c.mtime === mtime) { out.push(c); continue; }
      let texto: string;
      try { texto = readFileSync(arq, "utf8"); } catch { continue; }   // sumiu no meio da leitura
      const novo = entradaDaNota(caminho, texto, mtime);
      cache.set(chave, { mtime, ...novo });
      out.push(novo);
    }
  }
  return out;
}

/** Acha a nota de um [[link]]: nome exato em chamados, sessões, pastas extras ou na raiz. */
export function resolverLink(m: MapaDiario, nome: string, existe: (rel: string) => boolean): string | null {
  const n = String(nome ?? "").split("|")[0].split("#")[0].trim();
  if (!n || n.includes("..")) return null;
  for (const rel of [`${m.chamados}/${n}.md`, `${m.sessoes}/${n}.md`, ...m.leitura_extra.map((x) => `${x}/${n}.md`), `${n}.md`, n.endsWith(".md") ? n : ""]) {
    const c = rel && caminhoSeguro(rel);
    if (c && existe(c)) return c;
  }
  return null;
}

const ok = (corpo: unknown, status = 200) => ({ status, corpo });
const existeNoDiario = (m: MapaDiario, rel: string) => { const a = dentroDoDiario(m, rel); try { return !!a && lstatSync(a).isFile(); } catch { return false; } };

export function rotasDoDiario(mapa: () => Promise<MapaDiario | null>, q: Q): Record<string, RotaWeb> {
  const sem = ok({ erro: "este pacote não declara diário (diario: no .atlas/pacote.yaml)" }, 404);
  return {
    "/api/diario": async (url) => {
      const m = await mapa(); if (!m) return sem;
      const qy = (url.searchParams.get("q") ?? "").toLowerCase().trim();
      const plat = url.searchParams.get("plataforma") ?? "";
      const chamado = (url.searchParams.get("chamado") ?? "").toUpperCase().trim();
      const dias = Math.min(3650, Math.max(1, Number(url.searchParams.get("dias") ?? 30)));
      const completo = url.searchParams.get("completo") === "1";
      const desde = Date.now() - dias * 86400000;
      const todas = listar(m);
      const lista = todas
        .filter(({ e }) => new Date(e.inicio ?? e.mtime).getTime() >= desde || e.mtime >= desde)
        .filter(({ e }) => !plat || e.plataforma === plat)
        .filter(({ e }) => !chamado || e.chamados.includes(chamado))
        .filter(({ e, corpo }) => !qy || `${e.titulo} ${e.resumo} ${e.chamados.join(" ")}`.toLowerCase().includes(qy) || (completo && corpo.toLowerCase().includes(qy)))
        .map(({ e }) => e)
        .sort((a, b) => String(b.inicio).localeCompare(String(a.inicio)));
      const plataformas = Object.fromEntries([...new Set(todas.map((x) => x.e.plataforma))].map((p) => [p, todas.filter((x) => x.e.plataforma === p).length]));
      return ok({ entradas: lista.slice(0, 400), total: lista.length, plataformas, vault: existsSync(m.raiz) });
    },
    "/api/diario/nota": async (url) => {
      const m = await mapa(); if (!m) return sem;
      const c = caminhoSeguro(url.searchParams.get("caminho") ?? "");
      if (!c) return ok({ erro: "caminho inválido" }, 400);
      const arq = dentroDoDiario(m, c);
      if (!arq) return ok({ erro: "caminho inválido" }, 400);
      if (!existeNoDiario(m, c)) return ok({ erro: "nota não encontrada" }, 404);
      const { meta, corpo } = lerFrontmatter(readFileSync(arq, "utf8"));
      return ok({ caminho: c, pasta_vault: m.pasta_vault, obsidian: m.obsidian, chamados: m.chamados, sistema: m.sistema, meta, corpo, mtime: statSync(arq).mtimeMs });
    },
    "/api/diario/da-missao": async (url) => {
      const m = await mapa(); if (!m) return sem;
      const [r] = await q(`SELECT caminho FROM atlas.notas_obsidian WHERE missao_id=$1`, [Number(url.searchParams.get("id"))]);
      const c = r ? caminhoSeguro(String(r.caminho).replace(new RegExp(`^${m.pasta_vault.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`), "")) : null;
      return c && existeNoDiario(m, c) ? ok({ caminho: c }) : ok({ erro: "missão sem nota" }, 404);
    },
    "/api/diario/resolver": async (url) => {
      const m = await mapa(); if (!m) return sem;
      const c = resolverLink(m, url.searchParams.get("nome") ?? "", (rel) => existeNoDiario(m, rel));
      return c ? ok({ caminho: c }) : ok({ erro: "nota não encontrada" }, 404);
    },
  };
}
