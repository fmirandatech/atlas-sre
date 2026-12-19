/**
 * Adaptador GitLab (REST v4). Compatível com o 13.9 CE: só endpoints antigos, paginação por
 * x-next-page e total por x-total (ausente acima de 10 mil itens).
 */
import type { ProvedorCI, ProvedorDef, OrigemLida, RepoLido, ProjetoCI, PipelineCI, JobCI } from "../tipos.ts";
import { getJson, getTextoFim, getTexto, enviarJson } from "./http.ts";

const enc = (caminho: string) => encodeURIComponent(caminho.replace(/^\/+|\/+$/g, ""));

export function lerTotal(h: Headers): number | null {
  const t = h.get("x-total");
  return t != null && /^\d+$/.test(t) ? Number(t) : null;
}

export function repoDoGitlab(p: any): RepoLido {
  return { externo_id: String(p.id), url: String(p.web_url ?? ""), ramo_padrao: p.default_branch ?? null, descricao: p.description || null, arquivado: !!p.archived };
}

const STATUS: Record<string, PipelineCI["status"]> = { failed: "falhou", success: "sucesso" };

export function pipelineDoGitlab(p: any): PipelineCI {
  return { id: String(p.id), ref: p.ref ?? null, sha: p.sha ?? null, url: p.web_url ?? null, status: STATUS[p.status] ?? "outro",
    origem: p.source ?? null, atualizado_em: p.updated_at ?? p.created_at, criado_em: p.created_at ?? null };
}
export function jobDoGitlab(j: any): JobCI {
  return { id: String(j.id), nome: String(j.name ?? ""), stage: j.stage ?? null, failure_reason: j.failure_reason ?? null, url: j.web_url ?? null,
    disparado_por: j.user?.username ?? null, runner: j.runner?.description ?? null, permite_falha: !!j.allow_failure, terminou_em: j.finished_at ?? null };
}
export function projetoDoGitlab(p: any): ProjetoCI {
  return { id: String(p.id), caminho: String(p.path_with_namespace ?? ""), url: String(p.web_url ?? ""), atividade_em: p.last_activity_at ?? null };
}

export function gitlab(d: ProvedorDef): ProvedorCI {
  const api = d.api.replace(/\/+$/, "");
  const get = (path: string) => getJson(api + path, { "PRIVATE-TOKEN": d.token() });
  /** Segue o x-next-page até acabar ou bater o teto de páginas. */
  const todas = async (path: string, maxPaginas: number) => {
    const out: any[] = [];
    let pagina = "1";
    for (let i = 0; i < maxPaginas; i++) {
      const { corpo, h } = await get(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${pagina}`);
      if (!Array.isArray(corpo)) break;
      out.push(...corpo);
      const prox = h.get("x-next-page");
      if (!prox) break;
      pagina = prox;
    }
    return out;
  };
  const { token: _t, ...def } = d;
  return {
    def,
    async lerOrigem(tipo, caminho): Promise<OrigemLida> {
      if (tipo !== "grupo") throw new Error("no GitLab a origem é um grupo");
      const { corpo: g } = await get(`/groups/${enc(caminho)}?with_projects=false`);
      const { h } = await get(`/groups/${g.id}/projects?include_subgroups=true&simple=true&archived=false&per_page=1`);
      return { externo_id: String(g.id), nome: g.full_name ?? g.full_path, url: g.web_url, projetos: lerTotal(h) };
    },
    async lerRepositorio(caminho) {
      const { corpo } = await get(`/projects/${enc(caminho)}`);
      return repoDoGitlab(corpo);
    },
    async listarProjetos(o) {
      const id = o.externo_id ?? enc(o.caminho);
      return (await todas(`/groups/${id}/projects?include_subgroups=${o.incluir_subgrupos}&archived=false&simple=true&order_by=last_activity_at`, 20)).map(projetoDoGitlab);
    },
    async pipelinesDesde(projetoId, desde) {
      return (await todas(`/projects/${enc(projetoId)}/pipelines?updated_after=${encodeURIComponent(desde.toISOString())}&order_by=updated_at&sort=desc`, 5)).map(pipelineDoGitlab);
    },
    async jobsComFalha(projetoId, pipelineId) {
      return (await todas(`/projects/${enc(projetoId)}/pipelines/${encodeURIComponent(pipelineId)}/jobs?scope[]=failed`, 3)).map(jobDoGitlab);
    },
    async lerArquivo(repo, caminho, ref) {
      return getTexto(`${api}/projects/${enc(repo)}/repository/files/${encodeURIComponent(caminho)}/raw?ref=${encodeURIComponent(ref)}`, { "PRIVATE-TOKEN": d.token() });
    },
    async mrAberto(repo, branch) {
      const { corpo } = await get(`/projects/${enc(repo)}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`);
      return Array.isArray(corpo) && corpo.length ? { numero: `!${corpo[0].iid}`, url: corpo[0].web_url } : null;
    },
    async proporMudanca(repo, m) {
      const h = { "PRIVATE-TOKEN": d.token() };
      await enviarJson("POST", `${api}/projects/${enc(repo)}/repository/branches?branch=${encodeURIComponent(m.branch)}&ref=${encodeURIComponent(m.base)}`, h, {});
      await enviarJson("POST", `${api}/projects/${enc(repo)}/repository/commits`, h, {
        branch: m.branch, commit_message: m.mensagemCommit,
        actions: m.arquivos.map((a) => ({ action: a.acao, file_path: a.caminho, content: a.conteudo })),
      });
      const mr = await enviarJson("POST", `${api}/projects/${enc(repo)}/merge_requests`, h, {
        source_branch: m.branch, target_branch: m.base, title: m.titulo, description: m.descricao, remove_source_branch: true,
      });
      return { numero: `!${mr.iid}`, url: mr.web_url };
    },
    async fimDoLog(projetoId, jobId, maxBytes) {
      return getTextoFim(`${api}/projects/${enc(projetoId)}/jobs/${encodeURIComponent(jobId)}/trace`, { "PRIVATE-TOKEN": d.token() }, maxBytes);
    },
  };
}
