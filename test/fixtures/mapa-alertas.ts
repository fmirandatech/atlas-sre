// Mapa de alertas de teste (dados inventados) e a pasta de pacote com ele.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const credGrafana = () => {
  const d = mkdtempSync(join(tmpdir(), "cred-gf-"));
  writeFileSync(join(d, "grafana.env"), "GRAFANA_URL=http://x\nGRAFANA_TOKEN=tok-gf-1\n", { mode: 0o600 });
  return join(d, "grafana.env");
};

export const MAPA_ALERTAS = (url: string, arq: string) => `
alertas:
  grafana: { url: "${url}", credencial: { arquivo: ${arq}, token: GRAFANA_TOKEN } }
  chave: "alerta-{alertname}-{cluster}"
  ignorar: batimento
  batimento: batimento
  rotulos:
    severidade: [severidade, severity]
    ambiente: { rotulo: ambiente, valores: { prd: prod, prod: prod, hmg: staging, staging: staging, dev: dev }, por_regex: [{ rotulos: [cluster, loja_cluster], regex: "\\\\bteste\\\\b|loja-teste", valor: teste }] }
    dominio: dominio
    cluster: cluster
    pasta: grafana_folder
    quer_chamado: { rotulo: chamado, valor: sim }
    alvo: [instance, pod, deployment, service, cluster]
  anotacoes: { resumo: [resumo, summary], causa: causa_provavel, acao: acao }
  chamado:
    existente: 'project = OPS AND labels = "{chave}" AND statusCategory != Done ORDER BY created DESC'
    prioridade: { critica: High, aviso: Low }
    epico: OPS-1
    campos:
      project: { key: OPS }
      issuetype: { name: Tarefa }
      summary: "{resumo}"
      description: "{descricao_adf}"
      customfield_100: OPS-1
      labels: [OPS, alertas, "{chave}"]
      priority: { name: "{prioridade}" }
      assignee: { id: "{eu}" }
`;

export function pastaComAlertas(url = "https://grafana.exemplo", extra = "") {
  const p = mkdtempSync(join(tmpdir(), "alertas-"));
  mkdirSync(join(p, ".atlas"));
  writeFileSync(join(p, ".atlas", "pacote.yaml"), `nome: T\n${MAPA_ALERTAS(url, credGrafana())}${extra}`);
  return p;
}
