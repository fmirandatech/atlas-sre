/**
 * Ação de escrita da esteira: propor a correção num repositório de infra do operador (o que ele
 * cadastrou com papel) por MR/PR. Passa pelo portão como as ações dos pacotes: o card mostra
 * repositório, branch, arquivos e o tamanho da mudança; só executa depois da aprovação.
 * Nunca faz merge, nunca escreve no ramo padrão, nunca toca repositório que não foi cadastrado.
 */
import { z } from "zod";
import { q } from "../../db/client.ts";
import type { AcaoExterna } from "../pacote.ts";
import { montarProvedores } from "./cadastro.ts";
import { mascararSegredos } from "./assinatura.ts";
import { PAPEIS, type Papel } from "./tipos.ts";

const MAX_ARQUIVOS = 10, MAX_BYTES = 200_000;

/** Caminho de arquivo aceito no commit: relativo, sem "..", sem .git/. Pura, testada. */
export function caminhoSeguro(c: string): boolean {
  const s = String(c ?? "");
  return !!s && s.length <= 300 && !s.startsWith("/") && !s.includes("\\\\") && !s.split("/").some((p) => p === ".." || p === "." || p === "" || p === ".git") && !/[\u0000-\u001f]/.test(s);
}

/** Segredo literal no arquivo? Variável (Jinja, ${X}, $X), !vault e lookup não contam. Pura, testada. */
export function temSegredoLiteral(conteudo: string): string | null {
  for (const l of conteudo.split("\n")) {
    if (mascararSegredos(l) === l) continue;
    if (/\{\{|\$\{|\$[A-Z_][A-Z0-9_]*|!vault|lookup\(|secretKeyRef|vaultpath|<[a-z_-]+>|\*\*\*|changeme|example/i.test(l)) continue;
    return l.trim().replace(/([:=]\s*["']?)[^\s"']+/, "$1***").slice(0, 80);
  }
  return null;
}

/** Linhas acrescentadas e removidas (comparação por conjunto de linhas, para o card). Pura, testada. */
export function contarDiff(antes: string | null, depois: string): { mais: number; menos: number } {
  const a = (antes ?? "").split("\n"), d = depois.split("\n");
  const conta = (xs: string[]) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>());
  const ca = conta(a), cd = conta(d);
  let mais = 0, menos = 0;
  for (const [l, n] of cd) mais += Math.max(0, n - (ca.get(l) ?? 0));
  for (const [l, n] of ca) menos += Math.max(0, n - (cd.get(l) ?? 0));
  return antes == null ? { mais: d.length, menos: 0 } : { mais, menos };
}

/** Branch da missão: atlas/missao-N-<titulo>. Pura, testada. */
export function branchDaMissao(missao: number | null, titulo: string): string {
  const slug = titulo.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "correcao";
  return `atlas/missao-${missao ?? "manual"}-${slug}`;
}

const proporMr: AcaoExterna = {
  nome: "esteira_propor_mr",
  entrega: "MR proposto",
  descricao: "Propõe uma correção num dos repositórios de infra do operador cadastrados na Configuração com papel de gerência de configuração, provisionamento ou gitops: cria uma branch própria a partir do ramo padrão, faz um commit com o conteúdo COMPLETO de cada arquivo (até 10) e abre um MR/PR. Nunca faz merge nem escreve no ramo padrão. Leia o arquivo atual antes (ferramenta de leitura de arquivo) e mande o arquivo inteiro já corrigido.",
  schema: {
    repositorio: z.string().describe("caminho do repositório cadastrado, ex.: infra/iac/inventario"),
    titulo: z.string().min(5).max(120).describe("título do MR, curto e descritivo"),
    descricao: z.string().min(10).max(4000).describe("o que muda, por quê (a falha que motivou) e como testar"),
    arquivos: z.array(z.object({ caminho: z.string(), conteudo: z.string() })).min(1).max(MAX_ARQUIVOS).describe("arquivos completos, já corrigidos"),
  },
  async planejar(e, ctx) {
    const [r] = await q<any>(`SELECT provedor, caminho, papel, ramo_padrao, externo_id FROM atlas.repositorios WHERE caminho=$1`, [String(e.repositorio).replace(/^\/+|\/+$/g, "")]);
    if (!r) throw new Error(`${e.repositorio} não está cadastrado em Configuração > Repositórios; só proponho mudança em repositório cadastrado`);
    if (r.papel === "outro") throw new Error("o repositório não tem papel de infra (configuração, provisionamento ou gitops)");
    const { doPacote } = await import("../pacote.ts");
    const p = montarProvedores(doPacote.provedoresCI()).get(r.provedor);
    if (!p?.proporMudanca || !p.lerArquivo || !p.mrAberto) throw new Error(`o provedor ${r.provedor} ainda não aceita MR proposto`);
    const base = r.ramo_padrao ?? (await p.lerRepositorio(r.caminho)).ramo_padrao ?? "main";
    const branch = branchDaMissao(ctx.missaoId, e.titulo);
    const aberto = await p.mrAberto(r.caminho, branch);
    if (aberto) return { resumo: "", alvo: `${r.caminho} · ${branch}`, chamadas: [], categoria: "esteira-mr", jaFeito: `já existe o MR ${aberto.numero} desta missão: ${aberto.url}`, dados: null };
    const arquivos: Array<{ caminho: string; conteudo: string; acao: "create" | "update" }> = [];
    const linhas: string[] = [];
    for (const a of e.arquivos as Array<{ caminho: string; conteudo: string }>) {
      if (!caminhoSeguro(a.caminho)) throw new Error(`caminho de arquivo recusado: ${a.caminho}`);
      if (Buffer.byteLength(a.conteudo) > MAX_BYTES) throw new Error(`${a.caminho} passa de ${MAX_BYTES / 1000} KB`);
      const seg = temSegredoLiteral(a.conteudo);
      if (seg) throw new Error(`${a.caminho} parece ter senha ou token em texto (${seg}): segredo vai no Vault, não no repositório`);
      const atual = await p.lerArquivo(r.caminho, a.caminho, base);
      if (atual === a.conteudo) continue;
      const d = contarDiff(atual, a.conteudo);
      arquivos.push({ caminho: a.caminho, conteudo: a.conteudo, acao: atual == null ? "create" : "update" });
      linhas.push(`${atual == null ? "criar" : "alterar"} ${a.caminho} (+${d.mais} −${d.menos} linhas)`);
    }
    if (!arquivos.length) return { resumo: "", alvo: r.caminho, chamadas: [], categoria: "esteira-mr", jaFeito: "os arquivos já estão iguais no ramo padrão", dados: null };
    const titulo = `Atlas: ${e.titulo}`;
    const descricao = `${e.descricao}\n\nProposto pelo Atlas${ctx.missaoId ? ` (missão ${ctx.missaoId})` : ""}. Revisar e fazer o merge.`;
    return {
      resumo: `Propor MR no seu repositório de ${PAPEIS[r.papel as Papel]}: ${e.titulo}`,
      alvo: `${r.caminho} (${r.provedor})`,
      categoria: "esteira-mr",
      chamadas: [`branch ${branch} a partir de ${base}`, ...linhas, `MR ${branch} → ${base}: "${titulo}"`, "Nada vai para o ramo padrão sem o seu merge."],
      dados: { provedor: r.provedor, repo: r.caminho, base, branch, titulo, descricao, arquivos },
    };
  },
  async executar(plano) {
    const d: any = plano.dados;
    const { doPacote } = await import("../pacote.ts");
    const p = montarProvedores(doPacote.provedoresCI()).get(d.provedor)!;
    const mr = await p.proporMudanca!(d.repo, { base: d.base, branch: d.branch, titulo: d.titulo, descricao: d.descricao, mensagemCommit: d.titulo, arquivos: d.arquivos });
    return { ok: true, mensagem: `MR ${mr.numero} aberto em ${d.repo} (aguardando o seu merge).`, url: mr.url, itens: d.arquivos.map((a: any) => a.caminho) };
  },
};

export const acoesEsteira = (): AcaoExterna[] => [proporMr];
