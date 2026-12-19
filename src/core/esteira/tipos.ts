/**
 * Esteira (CI/CD), tipos do núcleo. Independente de provedor: o pacote declara as instâncias
 * (GitLab interno, GitHub da org...) e as credenciais; o núcleo fala com cada uma por um adaptador.
 */

export const PAPEIS = {
  configuracao: "gerência de configuração (ex.: ansible)",
  provisionamento: "provisionamento de infraestrutura (ex.: terraform)",
  gitops: "gitops e deploy (ex.: manifestos do ArgoCD)",
  outro: "outro",
} as const;
export type Papel = keyof typeof PAPEIS;

export type TipoProvedor = "gitlab" | "github";

/** Como o pacote declara uma instância. O token é lido na hora e nunca sai do processo. */
export interface ProvedorDef {
  id: string;              // ex.: "gitlab-interno"
  tipo: TipoProvedor;
  nome: string;            // ex.: "GitLab interno"
  api: string;             // ex.: http://git.exemplo/api/v4 ou https://api.github.com
  web: string;             // ex.: http://git.exemplo ou https://github.com
  token: () => string;
}

export interface OrigemLida { externo_id: string; nome: string; url: string; projetos: number | null }
export interface RepoLido { externo_id: string; url: string; ramo_padrao: string | null; descricao: string | null; arquivado: boolean }

export interface ProjetoCI { id: string; caminho: string; url: string; atividade_em: string | null }
export interface PipelineCI {
  id: string; ref: string | null; sha: string | null; url: string | null; disparado_por?: string | null;
  status: "falhou" | "sucesso" | "outro"; origem: string | null; atualizado_em: string; criado_em: string | null;
}
export interface JobCI {
  id: string; nome: string; stage: string | null; failure_reason: string | null; url: string | null;
  disparado_por: string | null; runner: string | null; permite_falha: boolean; terminou_em: string | null;
}

/** O que o núcleo pede a um provedor: conferir o cadastro e vigiar as pipelines. */
export interface ProvedorCI {
  def: Omit<ProvedorDef, "token">;
  lerOrigem(tipo: "grupo" | "org", caminho: string): Promise<OrigemLida>;
  lerRepositorio(caminho: string): Promise<RepoLido>;
  /** Projetos de uma origem (grupo com subgrupos, ou org), sem os arquivados. */
  listarProjetos?(origem: { externo_id: string | null; caminho: string; incluir_subgrupos: boolean }): Promise<ProjetoCI[]>;
  /** Pipelines atualizados desde `desde` (todos os status: o sucesso resolve a falha anterior). */
  pipelinesDesde?(projetoId: string, desde: Date): Promise<PipelineCI[]>;
  jobsComFalha?(projetoId: string, pipelineId: string): Promise<JobCI[]>;
  /** Só o fim do log do job (até `maxBytes`). */
  fimDoLog?(projetoId: string, jobId: string, maxBytes: number): Promise<string>;
  /** Conteúdo de um arquivo (null se não existe). */
  lerArquivo?(repo: string, caminho: string, ref: string): Promise<string | null>;
  /** MR/PR aberto desta branch, se houver. */
  mrAberto?(repo: string, branch: string): Promise<{ numero: string; url: string } | null>;
  /** Branch própria + um commit com os arquivos + MR/PR para `base`. Nunca faz merge. */
  proporMudanca?(repo: string, m: MudancaProposta): Promise<{ numero: string; url: string }>;
}

export interface MudancaProposta {
  base: string; branch: string; titulo: string; descricao: string; mensagemCommit: string;
  arquivos: Array<{ caminho: string; conteudo: string; acao: "create" | "update" }>;
}

/** Erro do provedor com o status HTTP, para a tela dizer "não achei" em vez de "erro". */
export class ErroProvedor extends Error {
  status: number;
  constructor(status: number, mensagem: string) { super(mensagem); this.status = status; }
}
