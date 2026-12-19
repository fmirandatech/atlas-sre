/**
 * Contexto da missão de follow-up de um chamado (porte do legado), lido na hora pelo MCP do pacote,
 * e o pedido da missão, que vem de um arquivo da pasta do pacote.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bolaDoChamado, diasDesde } from "./bola.ts";
import { chaveValida, type DepsComentar } from "./comentar.ts";
import { comentariosDe, dataIso, quemSou } from "./lista.ts";
import { jsonDaFerramenta, preencher, valorEm, type MapaChamados } from "./mapeamento.ts";

const corta = (s: string, n: number) => (s.length > n ? s.slice(0, n) + " …(cortado)" : s);

export async function contextoChamado(d: DepsComentar, chave: string): Promise<{ titulo: string; texto: string }> {
  if (!chaveValida(chave, d.mapa.prefixos)) return { titulo: chave, texto: `Chamado inválido: ${chave}.` };
  const f = d.mapa.ler.campos;
  const r = await d.chamar(d.mapa.ler.ferramenta, preencher(d.mapa.ler.argumentos, { chave }), { exige: "leitura" });
  const i = jsonDaFerramenta(r.texto);
  if (r.erro || !i) return { titulo: chave, texto: `Não consegui ler o chamado ${chave} agora: ${r.texto.slice(0, 300)}` };
  const v = (k: keyof typeof f) => { const x = valorEm(i, f[k]); return x === undefined || x === null ? null : x; };
  const s = (k: keyof typeof f, padrao = "?") => String(v(k) ?? padrao);
  const comentarios = comentariosDe(d.mapa, i, f.comentarios);
  const eu = await quemSou(d).catch((e) => { console.error(`chamados: não consegui saber quem é o operador: ${e?.message ?? e}`); return { nome: "", id: "" }; });
  const rotulos = Array.isArray(v("rotulos")) ? (v("rotulos") as unknown[]).map(String) : [];
  const bola = bolaDoChamado({ status: s("status", ""), assignee: v("responsavel") as string | null, reporter: v("requisitante") as string | null,
    labels: rotulos, team: v("time") as string | null, updated: dataIso(v("atualizado")), comentarios }, eu.nome, d.mapa.bola);
  const nota = await Promise.resolve(d.extras?.nota?.(chave)).catch(() => null);
  const anteriores = await d.q<any>(
    `SELECT id, coalesce(terminada_em, criada_em) AS quando, left(resultado, 1500) AS resultado FROM atlas.missoes
      WHERE contexto_tipo='chamado' AND contexto_ref=$1 AND resultado IS NOT NULL ORDER BY id DESC LIMIT 2`, [chave]);
  const texto = `Contexto: chamado ${chave} em nome de ${eu.nome || "operador"}, lido agora do sistema de chamados.
Título: ${s("titulo", "")}
Tipo: ${s("tipo")} · Status: ${s("status")} · Prioridade: ${s("prioridade")} · Time: ${s("time", "nenhum")}
Requisitante: ${s("requisitante")} · Responsável: ${s("responsavel", "ninguém")} · Labels: ${rotulos.join(", ") || "nenhuma"}
Aberto em ${dataIso(v("criado")).slice(0, 10)}, última atualização ${dataIso(v("atualizado")).slice(0, 16).replace("T", " ")}.
Com quem está a bola: ${bola.com === "comigo" ? `com ${eu.nome || "o operador"}` : `com ${bola.quem}`} (${bola.motivo}), há ${Math.floor(diasDesde(bola.desde))} dias.

Descrição:
${corta(String(v("descricao") ?? "").trim() || "(vazia)", 3000)}

Últimos comentários (do mais antigo para o mais novo):
${comentarios.slice(-10).map((c) => `- ${c.autor}, ${c.em.slice(0, 16).replace("T", " ")}: ${corta(c.texto, 900)}`).join("\n") || "(nenhum)"}
${nota ? `\n${corta(nota, 4500)}\n` : ""}
Follow-ups anteriores do Atlas: ${anteriores.length ? "\n" + anteriores.map((a) => `- missão ${a.id} em ${new Date(a.quando).toISOString().slice(0, 10)}:\n${a.resultado}`).join("\n") : "nenhum"}`;
  return { titulo: `${chave}: ${s("titulo", "")}`, texto };
}

/** O pedido da missão de follow-up: o arquivo do pacote, com {chave}, {titulo} e {operador}. */
export function pedidoFollowup(mapa: MapaChamados, pasta: string, chave: string, titulo: string, operador: string): string {
  return String(preencher(readFileSync(join(pasta, mapa.pedido), "utf8"), { chave, titulo, operador }));
}
