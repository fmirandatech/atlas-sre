/**
 * Projeto novo no GitLab a partir de um projeto de referência (porte do gitlab_criar_projeto do legado),
 * com as regras do pacote (demanda.projeto). Planejar só lê; executar só depois da aprovação.
 */
import { z } from "zod";
import type { AcaoExterna, ContextoAcao } from "../pacote.ts";
import type { ProvedorDef } from "../esteira/tipos.ts";
import { getJson, getTexto, enviarJson } from "../esteira/provedores/http.ts";
import { validarVariaveis, type MapaDemanda } from "./mapa.ts";

export interface DepsProjeto { mapa: MapaDemanda; provedor: ProvedorDef; conferirDono: (ctx: ContextoAcao) => Promise<string> }
const enc = (s: string | number) => encodeURIComponent(String(s));
const preencher = (t: string, v: Record<string, string>) => t.replace(/\{([a-z_]+)\}/g, (m, k) => (k in v ? v[k] : m));

export function cliente(p: ProvedorDef) {
  const api = p.api.replace(/\/+$/, "");
  const h = () => ({ "PRIVATE-TOKEN": p.token() });
  return {
    get: async (caminho: string) => { try { return (await getJson(api + caminho, h())).corpo; } catch (e: any) { if (e?.status === 404) return null; throw e; } },
    texto: (caminho: string) => getTexto(api + caminho, h()),
    enviar: (m: "POST" | "PUT", caminho: string, corpo: unknown) => enviarJson(m, api + caminho, h(), corpo),
    apagar: async (caminho: string) => {
      const r = await fetch(api + caminho, { method: "DELETE", headers: h(), signal: AbortSignal.timeout(30_000) });
      if (!r.ok && r.status !== 404) throw new Error(`DELETE ${caminho}: HTTP ${r.status}`);
    },
  };
}

export function acaoCriarProjeto(deps: () => Promise<DepsProjeto>): AcaoExterna {
  return {
    nome: "repo_criar_projeto",
    entrega: "projeto criado",
    descricao: "Cria um repositório novo num grupo do GitLab a partir de um projeto de referência, com as regras do pacote: arquivos copiados da referência (com as substituições), README, ramo padrão, ramos extras e as proteções da referência. Use repo_projeto antes para ver o grupo e escolher a referência.",
    schema: {
      grupo: z.string().describe("caminho do grupo/subgrupo"),
      nome: z.string().describe("nome do repositório novo"),
      referencia: z.string().describe("projeto de referência (caminho completo), de preferência do mesmo tipo"),
      variaveis: z.record(z.string()).optional().describe("variáveis que o pacote declara para o modelo (ex.: nome do projeto)"),
    },
    async planejar(e, ctx) {
      const d = await deps();
      const m = d.mapa.projeto;
      if (!m) throw new Error("o pacote não declara demanda.projeto");
      const nome = String(e.nome ?? "");
      if (!new RegExp(m.nome).test(nome)) throw new Error(`nome de repositório fora do padrão do pacote (${m.nome})`);
      const vars = validarVariaveis(m.variaveis, e.variaveis);
      const aviso = await d.conferirDono(ctx);
      const gl = cliente(d.provedor);
      const grupo = await gl.get(`/groups/${enc(e.grupo)}`);
      if (!grupo) throw new Error(`o grupo ${e.grupo} não existe`);
      const caminho = `${grupo.full_path}/${nome}`;
      const ja = await gl.get(`/projects/${enc(caminho)}`);
      if (ja) return { resumo: "", alvo: caminho, chamadas: [], categoria: "gitlab-escrita", jaFeito: `o projeto ${caminho} já existe (id ${ja.id}): ${ja.web_url}`, dados: null };
      if (grupo.project_creation_level === "noone") throw new Error(`o grupo ${grupo.full_path} está com criação de projeto travada; libere como maintainer`);
      const ref = await gl.get(`/projects/${enc(e.referencia)}`);
      if (!ref) throw new Error(`o projeto de referência ${e.referencia} não existe`);
      const refRamo = ref.default_branch ?? m.ramo_padrao;
      const tudo = { ...vars, repo: nome, chamado: ctx.contextoRef ? ` Chamado ${ctx.contextoRef}.` : "", missao: String(ctx.missaoId ?? "-") };
      // Nas substituições o valor passa por String.replace: $ das variáveis vira literal ($$).
      const tudoNoRegex = Object.fromEntries(Object.entries(tudo).map(([k, v]) => [k, v.replace(/\$/g, "$$$$")]));
      const arquivos: Array<{ caminho: string; conteudo: string }> = [];
      for (const f of m.arquivos) {
        let t = await gl.texto(`/projects/${ref.id}/repository/files/${enc(f)}/raw?ref=${enc(refRamo)}`);
        if (t == null) continue;
        for (const s of m.substituicoes.filter((x) => x.arquivo === f)) t = t.replace(new RegExp(s.regex, "m"), preencher(s.valor, tudoNoRegex));
        arquivos.push({ caminho: f, conteudo: t });
      }
      if (m.readme !== null) arquivos.push({ caminho: "README.md", conteudo: preencher(m.readme, tudo) });
      const prot = m.copiar_protecoes ? ((await gl.get(`/projects/${ref.id}/protected_branches`)) ?? []).map((b: any) => ({
        nome: String(b.name), push: b.push_access_levels?.[0]?.access_level ?? 40, merge: b.merge_access_levels?.[0]?.access_level ?? 40 })) : [];
      return {
        resumo: `Criar o repositório ${nome} com os arquivos de ${ref.path_with_namespace ?? e.referencia} (ramo ${refRamo})${aviso}`,
        alvo: `${d.provedor.nome} · ${caminho}`,
        categoria: "gitlab-escrita",
        chamadas: [
          `POST /projects {name: ${nome}, namespace: ${grupo.full_path}, visibility: ${m.visibilidade}, default_branch: ${m.ramo_padrao}}`,
          `POST /projects/:novo/repository/commits {branch: ${m.ramo_padrao}, ${arquivos.length} arquivos: ${arquivos.map((a) => a.caminho).join(", ")}}`,
          `PUT /projects/:novo {default_branch: ${m.ramo_padrao}}`,
          ...m.ramos_extras.map((r) => `POST /projects/:novo/repository/branches {branch: ${r}, ref: ${m.ramo_padrao}}`),
          ...prot.map((p: any) => `POST /projects/:novo/protected_branches {name: ${p.nome}, push: ${p.push}, merge: ${p.merge}}`),
          ...arquivos.map((a) => `conteúdo de ${a.caminho}:\n${a.conteudo.length > 1200 ? a.conteudo.slice(0, 1200) + "\n…(cortado)" : a.conteudo}`),
        ],
        dados: { grupoId: grupo.id, nome, caminho, arquivos, prot, ramo: m.ramo_padrao, extras: m.ramos_extras, vis: m.visibilidade, mensagem: preencher(m.mensagem_commit, tudo) },
      };
    },
    async executar(plano) {
      const p: any = plano.dados;
      const gl = cliente((await deps()).provedor);
      const feitos: string[] = [];
      try {
        const novo = await gl.enviar("POST", "/projects", { name: p.nome, path: p.nome, namespace_id: p.grupoId, visibility: p.vis, default_branch: p.ramo, initialize_with_readme: false });
        feitos.push(`projeto criado (id ${novo.id})`);
        await gl.enviar("POST", `/projects/${novo.id}/repository/commits`, { branch: p.ramo, commit_message: p.mensagem, actions: p.arquivos.map((a: any) => ({ action: "create", file_path: a.caminho, content: a.conteudo })) });
        feitos.push(`commit inicial em ${p.ramo}`);
        await gl.enviar("PUT", `/projects/${novo.id}`, { default_branch: p.ramo });
        for (const r of p.extras) { await gl.enviar("POST", `/projects/${novo.id}/repository/branches?branch=${enc(r)}&ref=${enc(p.ramo)}`, {}); feitos.push(`ramo ${r}`); }
        for (const b of p.prot) {
          const corpo = { name: b.nome, push_access_level: b.push, merge_access_level: b.merge };
          try { await gl.enviar("POST", `/projects/${novo.id}/protected_branches`, corpo); }
          catch (e: any) {
            // O GitLab pode ter protegido o ramo padrão sozinho: troca pela proteção da referência.
            if (e?.status !== 409) throw e;
            await gl.apagar(`/projects/${novo.id}/protected_branches/${enc(b.nome)}`);
            await gl.enviar("POST", `/projects/${novo.id}/protected_branches`, corpo);
          }
          feitos.push(`proteção de ${b.nome}`);
        }
        return { ok: true, mensagem: `Projeto ${p.caminho} criado (id ${novo.id}), com ${p.arquivos.length} arquivos${p.prot.length ? " e as proteções da referência" : ""}.`, url: novo.web_url };
      } catch (e: any) {
        throw new Error(`${String(e?.message ?? e).slice(0, 300)}${feitos.length ? ` (já feito: ${feitos.join(", ")}; complete no GitLab)` : ""}`);
      }
    },
  };
}

/** Leituras de apoio (sem portão): projeto ou grupo, e a árvore de uma pasta com filtro. */
export async function lerProjetoOuGrupo(p: ProvedorDef, caminho: string) {
  const gl = cliente(p);
  const pr = await gl.get(`/projects/${enc(caminho)}`);
  if (pr) {
    const prot = (await gl.get(`/projects/${pr.id}/protected_branches`)) ?? [];
    return { tipo: "projeto", id: pr.id, caminho: pr.path_with_namespace, ramo_padrao: pr.default_branch, visibilidade: pr.visibility, url: pr.web_url,
      protegidas: prot.map((b: any) => ({ nome: b.name, push: b.push_access_levels?.[0]?.access_level, merge: b.merge_access_levels?.[0]?.access_level })) };
  }
  const g = await gl.get(`/groups/${enc(caminho)}`);
  if (!g) return `não existe: ${caminho}`;
  const ps = (await gl.get(`/groups/${g.id}/projects?per_page=100&simple=true`)) ?? [];
  return { tipo: "grupo", id: g.id, caminho: g.full_path, criacao_de_projeto: g.project_creation_level, projetos: ps.map((x: any) => x.path) };
}

export async function listarPasta(p: ProvedorDef, projeto: string, pasta: string, termo: string, ref?: string) {
  const gl = cliente(p);
  const pr = await gl.get(`/projects/${enc(projeto)}`);
  if (!pr) return `não existe: ${projeto}`;
  const out: string[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const t = await gl.get(`/projects/${pr.id}/repository/tree?path=${enc(pasta)}&per_page=100&page=${pagina}&ref=${enc(ref ?? pr.default_branch ?? "main")}`);
    if (!Array.isArray(t) || !t.length) break;
    out.push(...t.filter((x: any) => !termo || String(x.path).includes(termo)).map((x: any) => x.path));
  }
  return out.length ? out : `nada em ${pasta}${termo ? ` com "${termo}"` : ""}`;
}
