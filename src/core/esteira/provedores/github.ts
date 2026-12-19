/**
 * Adaptador GitHub (REST). Origem = org; repositório e projeto = dono/nome.
 * Pipelines = workflow runs do Actions; jobs = jobs do run; log = log do job (redireciona para o blob).
 * Escrita (branch, commit e PR) só pelas ações aprovadas no portão.
 */
import type { ProvedorCI, ProvedorDef, OrigemLida, RepoLido, ProjetoCI, PipelineCI, JobCI } from "../tipos.ts";
import { getJson, getTextoFim, getTexto, enviarJson } from "./http.ts";

export function repoDoGithub(r: any): RepoLido {
  return { externo_id: String(r.full_name ?? r.id), url: String(r.html_url ?? ""), ramo_padrao: r.default_branch ?? null, descricao: r.description || null, arquivado: !!r.archived };
}
export function projetoDoGithub(r: any): ProjetoCI {
  return { id: String(r.full_name), caminho: String(r.full_name), url: String(r.html_url ?? ""), atividade_em: r.pushed_at ?? r.updated_at ?? null };
}
const CONCLUSAO: Record<string, PipelineCI["status"]> = { failure: "falhou", timed_out: "falhou", startup_failure: "falhou", success: "sucesso" };
export function pipelineDoGithub(r: any): PipelineCI {
  return { id: String(r.id), ref: r.head_branch ?? null, sha: r.head_sha ?? null, url: r.html_url ?? null,
    status: r.status === "completed" ? CONCLUSAO[r.conclusion] ?? "outro" : "outro", origem: r.event ?? null,
    atualizado_em: r.updated_at ?? r.created_at, criado_em: r.created_at ?? null, disparado_por: r.triggering_actor?.login ?? r.actor?.login ?? null };
}
export function jobDoGithub(j: any, run?: PipelineCI): JobCI {
  return { id: String(j.id), nome: String(j.name ?? ""), stage: j.workflow_name ?? null,
    failure_reason: j.conclusion === "timed_out" ? "job_execution_timeout" : null, url: j.html_url ?? null,
    disparado_por: run?.disparado_por ?? null, runner: j.runner_name ?? null, permite_falha: false, terminou_em: j.completed_at ?? null };
}
/** Próxima página pelo cabeçalho Link (rel="next"). */
export function proximaPagina(link: string | null): string | null {
  const m = String(link ?? "").match(/<([^>]+)>;\s*rel="next"/);
  return m ? m[1] : null;
}

export function github(d: ProvedorDef): ProvedorCI {
  const api = d.api.replace(/\/+$/, "");
  const h = () => ({ Authorization: `Bearer ${d.token()}`, "X-GitHub-Api-Version": "2022-11-28" });
  const get = (path: string) => getJson(path.startsWith("http") ? path : api + path, h());
  const todas = async (path: string, campo: string | null, maxPaginas: number) => {
    const out: any[] = [];
    let url: string | null = `${api}${path}${path.includes("?") ? "&" : "?"}per_page=100`;
    for (let i = 0; url && i < maxPaginas; i++) {
      const { corpo, h: cab } = await get(url);
      out.push(...(campo ? corpo?.[campo] ?? [] : corpo ?? []));
      url = proximaPagina(cab.get("link"));
    }
    return out;
  };
  const runs = new Map<string, PipelineCI>();
  const { token: _t, ...def } = d;
  return {
    def,
    async lerOrigem(tipo, caminho): Promise<OrigemLida> {
      if (tipo !== "org") throw new Error("no GitHub a origem é uma org");
      const { corpo: o } = await get(`/orgs/${encodeURIComponent(caminho)}`);
      // O total da org (total_private_repos) só vem para quem administra: conta os repositórios que o token enxerga.
      const visiveis = (await todas(`/orgs/${encodeURIComponent(caminho)}/repos?type=all`, null, 10)).filter((r) => !r.archived).length;
      return { externo_id: String(o.login ?? caminho), nome: o.name || o.login, url: o.html_url, projetos: visiveis };
    },
    async lerRepositorio(caminho) {
      const { corpo } = await get(`/repos/${caminho.split("/").map(encodeURIComponent).join("/")}`);
      return repoDoGithub(corpo);
    },
    async listarProjetos(o) {
      return (await todas(`/orgs/${encodeURIComponent(o.caminho)}/repos?type=all&sort=pushed`, null, 10)).filter((r) => !r.archived).map(projetoDoGithub);
    },
    async pipelinesDesde(repo, desde) {
      const lista = (await todas(`/repos/${repo}/actions/runs?created=${encodeURIComponent(">=" + desde.toISOString().slice(0, 19) + "Z")}`, "workflow_runs", 5)).map(pipelineDoGithub);
      for (const r of lista) runs.set(`${repo}#${r.id}`, r);
      return lista;
    },
    async jobsComFalha(repo, runId) {
      const jobs = await todas(`/repos/${repo}/actions/runs/${encodeURIComponent(runId)}/jobs?filter=latest`, "jobs", 3);
      return jobs.filter((j) => ["failure", "timed_out"].includes(j.conclusion)).map((j) => jobDoGithub(j, runs.get(`${repo}#${runId}`)));
    },
    async fimDoLog(repo, jobId, maxBytes) {
      // 302 para um blob assinado: o fetch segue e não repassa o Authorization para outro host.
      return getTextoFim(`${api}/repos/${repo}/actions/jobs/${encodeURIComponent(jobId)}/logs`, h(), maxBytes);
    },
    async lerArquivo(repo, caminho, ref) {
      return getTexto(`${api}/repos/${repo}/contents/${caminho.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`, { ...h(), Accept: "application/vnd.github.raw+json" });
    },
    async mrAberto(repo, branch) {
      const { corpo } = await get(`/repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${repo.split("/")[0]}:${branch}`)}`);
      return Array.isArray(corpo) && corpo.length ? { numero: `#${corpo[0].number}`, url: corpo[0].html_url } : null;
    },
    async proporMudanca(repo, m) {
      // Branch a partir da base; um commit por arquivo pela API de contents; depois o PR.
      const { corpo: base } = await get(`/repos/${repo}/git/ref/heads/${encodeURIComponent(m.base)}`);
      await enviarJson("POST", `${api}/repos/${repo}/git/refs`, h(), { ref: `refs/heads/${m.branch}`, sha: base.object.sha });
      for (const a of m.arquivos) {
        const caminho = a.caminho.split("/").map(encodeURIComponent).join("/");
        let sha: string | undefined;
        if (a.acao === "update") { const { corpo } = await get(`/repos/${repo}/contents/${caminho}?ref=${encodeURIComponent(m.branch)}`); sha = corpo?.sha; }
        await enviarJson("PUT", `${api}/repos/${repo}/contents/${caminho}`, h(), { message: m.mensagemCommit, content: Buffer.from(a.conteudo).toString("base64"), branch: m.branch, ...(sha ? { sha } : {}) });
      }
      const pr = await enviarJson("POST", `${api}/repos/${repo}/pulls`, h(), { title: m.titulo, body: m.descricao, head: m.branch, base: m.base });
      return { numero: `#${pr.number}`, url: pr.html_url };
    },
  };
}
