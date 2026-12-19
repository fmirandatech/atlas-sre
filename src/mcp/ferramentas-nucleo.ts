/**
 * Ferramentas de leitura do núcleo: funcionam com qualquer pacote (e sem nenhum),
 * porque só leem o modelo de dados do Atlas (atlas.hosts, atlas.findings).
 * Pacote que publicar uma ferramenta com o mesmo nome não a substitui.
 */
import { z } from "zod";
import { tool } from "@anthropic-ai/claude-agent-sdk";
import { q } from "../db/client.ts";

const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 1) }] });

export function ferramentasDoNucleo(): any[] {
  return [
    tool("inventario",
      "Host no inventário do Atlas: ambiente, classe prod/não-prod, cluster, papel, grupos, IP, protegido. Aceita hostname, IP, nome de cluster (lista os hosts) ou \"clusters\" (resumo de todos os clusters).",
      { busca: z.string() },
      async ({ busca }) => {
        const b = busca.trim();
        if (!b || /^(clusters?|todos|\*)$/i.test(b)) {
          return ok(await q(
            `SELECT cluster, ambiente, classe, count(*)::int AS hosts, count(*) FILTER (WHERE protegido)::int AS protegidos
               FROM atlas.hosts WHERE ativo GROUP BY 1,2,3 ORDER BY 1`));
        }
        return ok(await q(
          `SELECT hostname, host(ip) AS ip, ambiente, classe, cluster, papel, grupos, protegido, protegido_motivo
             FROM atlas.hosts WHERE ativo AND (hostname = upper($1) OR host(ip) = $1 OR cluster = $1) ORDER BY hostname LIMIT 60`,
          [b]));
      }),

    tool("findings_abertos",
      "Findings abertos agora (problemas detectados pelos sensores), do mais grave para o menos grave. Filtra opcionalmente por host ou cluster.",
      { filtro: z.string().optional().describe("hostname ou cluster; vazio = todos") },
      async ({ filtro }) => {
        const f = (filtro ?? "").trim();
        return ok(await q(
          `SELECT id, titulo, severity, classe, hostname, cluster, familia, first_seen::text, ocorrencias
             FROM atlas.findings WHERE status='aberto' AND ($1 = '' OR hostname = upper($1) OR cluster = $1)
            ORDER BY CASE severity WHEN 'crit' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, first_seen LIMIT 60`, [f]));
      }),

    tool("ler_anexo",
      "Lê um trecho de um anexo de texto ou planilha (CSV por aba) que o operador mandou nesta missão. Use quando o anexo veio cortado na mensagem. O id está na lista \"Anexos enviados pelo operador\".",
      { id: z.string(), inicio: z.number().int().min(1).optional().describe("linha inicial (1 = primeira)"), linhas: z.number().int().min(1).max(2000).optional() },
      async ({ id, inicio, linhas }) => {
        const { lerTrecho } = await import("../core/anexos.ts");
        try { return ok(await lerTrecho(id, inicio ?? 1, linhas ?? 400, Number(process.env.ATLAS_MISSAO_ID) || null)); }
        catch (e: any) { return ok(`não consegui ler: ${e.message}`); }
      }),

    tool("repo_arquivo",
      "Lê um arquivo de um repositório no GitLab ou GitHub do operador pela API (só leitura): os repositórios de infra cadastrados (ansible, terraform, gitops) e os projetos das squads. Use antes de propor um MR com esteira_propor_mr, que pede o arquivo inteiro já corrigido.",
      { repositorio: z.string().describe("caminho, ex.: infra/iac/inventario ou dono/repo"), caminho: z.string().describe("arquivo dentro do repositório"), ref: z.string().optional().describe("branch ou tag; vazio = ramo padrão"), provedor: z.string().optional() },
      async ({ repositorio, caminho, ref, provedor }) => {
        const { doPacote } = await import("../core/pacote.ts");
        const { montarProvedores } = await import("../core/esteira/cadastro.ts");
        const provs = montarProvedores(doPacote.provedoresCI());
        const [cad] = await q<any>(`SELECT provedor, ramo_padrao FROM atlas.repositorios WHERE caminho=$1`, [repositorio]);
        const p = provs.get(provedor ?? cad?.provedor ?? [...provs.keys()][0]);
        if (!p?.lerArquivo) return ok("nenhum GitLab/GitHub declarado para ler arquivos");
        try {
          const r = ref ?? cad?.ramo_padrao ?? (await p.lerRepositorio(repositorio)).ramo_padrao ?? "main";
          const t = await p.lerArquivo(repositorio, caminho, r);
          return ok(t == null ? `não existe: ${caminho} em ${repositorio}@${r}` : t.slice(0, 30_000));
        } catch (e: any) { return ok(`não consegui ler: ${e.message}`); }
      }),
    tool("repo_projeto",
      "Projeto ou grupo do GitLab do operador (só leitura): existe? id, ramo padrão, ramos protegidos; num grupo, a criação de projeto e os projetos dele.",
      { caminho: z.string().describe("caminho do projeto ou do grupo"), provedor: z.string().optional().describe("id do provedor, se houver mais de um") },
      async ({ caminho, provedor }) => {
        const p = await provedorGitlab(provedor);
        if (!p) return ok("nenhum GitLab declarado");
        const { lerProjetoOuGrupo } = await import("../core/demanda/projeto.ts");
        try { return ok(await lerProjetoOuGrupo(p, caminho)); } catch (e: any) { return ok(`não consegui ler: ${e.message}`); }
      }),
    tool("repo_listar",
      "Lista o conteúdo de uma pasta de um repositório do GitLab (só leitura), com um termo opcional para filtrar (ex.: apps do gitops parecidos com um app novo).",
      { projeto: z.string(), pasta: z.string().describe("pasta dentro do repositório, ex.: apps"), termo: z.string().optional(), ref: z.string().optional(), provedor: z.string().optional() },
      async ({ projeto, pasta, termo, ref, provedor }) => {
        const p = await provedorGitlab(provedor);
        if (!p) return ok("nenhum GitLab declarado");
        const { listarPasta } = await import("../core/demanda/projeto.ts");
        try { return ok(await listarPasta(p, projeto, pasta, termo ?? "", ref)); } catch (e: any) { return ok(`não consegui ler: ${e.message}`); }
      }),
    tool("vault_existe",
      "Diz se o segredo de um app existe no Vault do pacote num ambiente e quais CHAVES ele tem (nunca os valores). Só leitura.",
      { ambiente: z.string(), variaveis: z.record(z.string()).describe("as variáveis do path que o pacote declara (ex.: dominio, app)") },
      async ({ ambiente, variaveis }) => {
        const { pastaDaMissao } = await import("../core/motores/ambiente.ts");
        const { lerMapaVault, vaultExiste } = await import("../core/demanda/vault.ts");
        try {
          const m = lerMapaVault(pastaDaMissao());
          if (!m) return ok("este pacote não declara Vault (vault: no .atlas/pacote.yaml)");
          return ok(await vaultExiste(m, ambiente, variaveis));
        } catch (e: any) { return ok(`não consegui ler: ${e.message}`); }
      }),
  ];
}

async function provedorGitlab(id?: string) {
  const { doPacote } = await import("../core/pacote.ts");
  const gls = doPacote.provedoresCI().filter((p) => p.tipo === "gitlab");
  return id ? gls.find((p) => p.id === id) : gls[0];
}

/** Núcleo primeiro; ferramenta de pacote com nome repetido fica de fora. */
export async function ferramentasDeLeitura(extrasDoPacote: () => Promise<any[]>): Promise<any[]> {
  const nucleo = ferramentasDoNucleo();
  const nomes = new Set(nucleo.map((t) => t.name));
  return [...nucleo, ...(await extrasDoPacote()).filter((t) => !nomes.has(t.name) && nomes.add(t.name))];
}
