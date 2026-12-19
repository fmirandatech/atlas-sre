/**
 * Triagem grátis de uma falha de pipeline: infra (é com o DevOps) ou aplicação (é com a squad).
 * Primeiro o motivo que o próprio GitLab dá ao job; depois as regras sobre o fim do log.
 * As regras do pacote vêm antes das genéricas. Pura, testada.
 */
import type { Papel } from "./tipos.ts";

export type Classe = "infra" | "aplicacao" | "indefinida";
export interface RegraTriagem {
  id: string;
  classe: Exclude<Classe, "indefinida">;
  regex: RegExp;
  dica: string;                 // o que fazer, em português
  papel?: Papel;                // onde a correção costuma morar (ex.: configuracao = ansible dos runners)
}
export interface Triagem { classe: Classe; regra: string | null; dica: string | null; papel: Papel | null }

/** failure_reason do GitLab que nunca é culpa do código da squad. */
const MOTIVO_INFRA: Record<string, string> = {
  runner_system_failure: "o runner falhou antes ou durante o job (falha do sistema do runner)",
  stuck_or_timeout_failure: "o job ficou preso ou passou do tempo: veja se há runner disponível para as tags dele",
  scheduler_failure: "o GitLab não conseguiu agendar o job em um runner",
  runner_unsupported: "o runner não suporta o que o job pede (versão ou recurso)",
  api_failure: "falha de comunicação entre o runner e o GitLab",
  data_integrity_failure: "falha de integridade de dados no GitLab",
  job_execution_timeout: "o job passou do tempo máximo de execução",
  stale_schedule: "o agendamento do job venceu sem runner",
  archived_failure: "o projeto está arquivado",
  no_matching_runner: "nenhum runner atende às tags do job",
};
const MOTIVO_APLICACAO: Record<string, string> = {
  unmet_prerequisites: "pré-requisito do job não atendido",
  forward_deployment_failure: "deploy bloqueado porque um pipeline mais novo já fez deploy",
  protected_environment_failure: "o ambiente protegido não permite deploy por este usuário",
  insufficient_bridge_permissions: "sem permissão para disparar o pipeline filho",
};

export const REGRAS_GENERICAS: RegraTriagem[] = [
  { id: "disco-cheio", classe: "infra", regex: /no space left on device|disk quota exceeded|not enough space/i, dica: "o disco do runner (ou do build) encheu: limpar imagens e build cache do worker e conferir a retenção", papel: "configuracao" },
  { id: "oom", classe: "infra", regex: /exit code 137|OOMKilled|out of memory|Killed\s*$|JavaScript heap out of memory/i, dica: "o processo morreu por memória: limite do container do job ou RAM do runner", papel: "configuracao" },
  { id: "registry-acesso", classe: "infra", regex: /pull access denied|manifest unknown|unauthorized: authentication required|denied: requested access to the resource is denied|toomanyrequests|error pulling image|failed to pull image/i, dica: "o runner não conseguiu baixar a imagem: credencial do registry, nome da imagem ou limite de download" },
  { id: "certificado", classe: "infra", regex: /x509:|certificate signed by unknown authority|certificate has expired|SSL certificate problem|unable to get local issuer certificate/i, dica: "problema de certificado: CA ausente no runner ou na imagem, ou certificado vencido no destino", papel: "configuracao" },
  { id: "dns", classe: "infra", regex: /could not resolve host|temporary failure in name resolution|no such host|name or service not known|getaddrinfo (?:ENOTFOUND|EAI_AGAIN)/i, dica: "o runner não resolveu o nome do destino: DNS do runner ou nome errado", papel: "configuracao" },
  { id: "rede", classe: "infra", regex: /connection refused|i\/o timeout|context deadline exceeded|connection reset by peer|ETIMEDOUT|ECONNREFUSED|ECONNRESET|network is unreachable|failed to connect to/i, dica: "o runner não alcançou um serviço (registry, Nexus, cluster): rede, firewall ou o serviço fora do ar" },
  { id: "docker-daemon", classe: "infra", regex: /cannot connect to the docker daemon|error during connect|docker: command not found/i, dica: "o job não achou o Docker: serviço docker-in-docker, socket ou imagem do runner", papel: "configuracao" },
  { id: "git-ausente", classe: "infra", regex: /\bgit: (?:not found|command not found)|fatal: unable to access .*git/i, dica: "a imagem do job não tem git ou não alcança o GitLab: imagem padrão do runner ou credencial", papel: "configuracao" },
  { id: "runner-sistema", classe: "infra", regex: /there has been a runner system failure|ERROR: Preparation failed|failed to create container|error response from daemon/i, dica: "falha do runner ao preparar o ambiente do job", papel: "configuracao" },
  { id: "dotnet-build", classe: "aplicacao", regex: /error (?:CS|MSB|NU)\d{3,5}|Build FAILED/i, dica: "erro de compilação .NET no código ou nas dependências do projeto" },
  { id: "node-build", classe: "aplicacao", regex: /npm ERR!|error TS\d{3,5}|ERR_PNPM|yarn (?:error|run v.*\n.*error)|SyntaxError:|Module not found|Cannot find module/i, dica: "erro de build ou de dependência no projeto Node" },
  { id: "testes", classe: "aplicacao", regex: /tests? failed|failing tests?|\d+ failed,|FAILED \(failures=|AssertionError|Test Run Failed/i, dica: "teste automatizado falhou" },
  { id: "java-build", classe: "aplicacao", regex: /BUILD FAILURE|COMPILATION ERROR|\[ERROR\] Failed to execute goal/i, dica: "erro de build Maven ou Gradle no projeto" },
  { id: "python", classe: "aplicacao", regex: /ModuleNotFoundError|ImportError:|Traceback \(most recent call last\)/i, dica: "erro do código ou das dependências Python" },
  { id: "lint-sonar", classe: "aplicacao", regex: /quality gate (?:failed|status: error)|QUALITY GATE STATUS: FAILED/i, dica: "o quality gate do Sonar reprovou o código" },
];

export function triar(f: { failure_reason?: string | null; linha?: string | null; trecho?: string | null }, regrasPacote: RegraTriagem[] = []): Triagem {
  const motivo = f.failure_reason ?? "";
  if (MOTIVO_INFRA[motivo]) return { classe: "infra", regra: `motivo:${motivo}`, dica: MOTIVO_INFRA[motivo], papel: "configuracao" };
  if (MOTIVO_APLICACAO[motivo]) return { classe: "aplicacao", regra: `motivo:${motivo}`, dica: MOTIVO_APLICACAO[motivo], papel: null };
  const alvo = `${f.linha ?? ""}\n${f.trecho ?? ""}`;
  // Primeiro a linha do erro (mais específica); depois o fim do log todo.
  for (const texto of [f.linha ?? "", alvo]) {
    for (const r of [...regrasPacote, ...REGRAS_GENERICAS]) {
      if (r.regex.test(texto)) return { classe: r.classe, regra: r.id, dica: r.dica, papel: r.papel ?? null };
    }
  }
  // script_failure sem regra: o script do projeto falhou, mas sem saber por quê. A IA (ou você) decide.
  return { classe: "indefinida", regra: null, dica: null, papel: null };
}
