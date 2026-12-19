/**
 * Configuração do núcleo do Atlas: tunáveis do `config.env` (ambiente do processo
 * por cima) e segredos de ~/.config/atlas/secrets.env, fora do repositório.
 *
 * Aqui só o que é do núcleo: banco, portas, credencial do modelo, executor.
 * O que é de um ambiente (Jira, GitLab, Grafana, VPN...) mora no pacote, que
 * estende este objeto (ex.: packs/exemplo/pacote.ts). O que é escolha de
 * produto (pacotes, motores, perfis, operador) mora em atlas.config.yaml
 * (src/core/configuracao.ts).
 */
import { doRegistro } from "./registro.ts";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as lerYaml } from "yaml";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const HOME = homedir();

/**
 * Lê um arquivo no formato `KEY=value` (o mesmo que o `EnvironmentFile=` do
 * systemd aceita). Ignora comentários e linhas vazias, e tira aspas em volta.
 *
 * O `\r`/`\n` é removido do VALOR de propósito: o JIRA_API_TOKEN carrega uma
 * quebra de linha que já quebrou o `curl -u` das skills — o mesmo `tr -d '\r\n'`
 * que elas fazem, aqui.
 */
export function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) {
      value = value.slice(1, -1);
    }
    out[key] = value.replace(/[\r\n]/g, "");
  }
  return out;
}

/** Tunáveis: `config.env` como base, ambiente do processo por cima. */
const tunables = { ...readEnvFile(join(ROOT, "config.env")), ...process.env } as Record<string, string>;

// ~/.config/atlas é o lugar novo; ~/.config/bom-dia fica como fallback do nome antigo.
export const secrets = {
  ...readEnvFile(join(HOME, ".config", "bom-dia", "secrets.env")),
  ...readEnvFile(join(HOME, ".config", "atlas", "secrets.env")),
};

/**
 * Tunável pelo nome curto. Procura `ATLAS_<nome>` e, por compatibilidade com o
 * env do Bom Dia (nome antigo do projeto), `BOMDIA_<nome>`.
 */
export function raw(key: string): string | undefined {
  return tunables[`ATLAS_${key}`] ?? tunables[`BOMDIA_${key}`];
}
export function get(key: string, fallback = ""): string {
  return raw(key) ?? fallback;
}
export function num(key: string, fallback: number): number {
  const v = raw(key);
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) ? n : fallback;
}

/**
 * Senha do Postgres: ATLAS_DB_PASSWORD em ~/.config/atlas/secrets.env, ou lida de
 * outro arquivo env que já a guarda (ATLAS_DB_PASSWORD_FILE + ATLAS_DB_PASSWORD_KEY),
 * para não duplicar a senha quando o banco é compartilhado com outro sistema.
 */
function dbPassword(): string {
  const direta = secrets.ATLAS_DB_PASSWORD || secrets.BOMDIA_DB_PASSWORD || raw("DB_PASSWORD");
  if (direta) return direta;
  const arq = raw("DB_PASSWORD_FILE");
  if (!arq) return "";
  return readEnvFile(arq.replace(/^~(?=\/)/, HOME))[raw("DB_PASSWORD_KEY") || "ATLAS_DB_PASSWORD"] || "";
}

/**
 * Arquivo que o painel toca para pedir uma atualização manual. Quem observa é o
 * systemd (`atlas-trigger.path`), não o painel: assim a UI continua sem
 * executar comando nenhum, e o run manual sai no journal igual ao agendado.
 */
export const TRIGGER_FILE = join(ROOT, "state", "trigger-daily");

/** Pedido de reinvestigação vindo do painel: uma chave de caso por linha. */
export const TRIGGER_INVEST = join(ROOT, "state", "trigger-invest");

/** Pedido de atualizar frentes e cobranças vindo do painel. */
export const TRIGGER_FRENTES = join(ROOT, "state", "trigger-frentes");

/**
 * Instância de um pacote do registro (ATLAS_PACOTE=<id>): banco e portas vêm do pacotes.yaml,
 * por cima do config.env. Sem ATLAS_PACOTE, tudo como antes.
 */
export const INSTANCIA = process.env.ATLAS_PACOTE ? doRegistro(process.env.ATLAS_PACOTE) : null;

/** O atlas.config.yaml geral: as escolhas da pessoa nesta máquina (o terminal, o tema padrão). */
export const CAMINHO_CONFIG_GERAL = join(ROOT, "atlas.config.yaml");

/**
 * De onde vem o `tema:` da instalação, na mesma regra do terminal (src/core/assumir.ts): sem
 * instância, o arquivo de ATLAS_CONFIG (o atlas.config.yaml desta instalação, quando fica fora do
 * repositório) vence se declarar `tema:`, e depois vem o geral da raiz. Em instância de pacote,
 * ATLAS_CONFIG é o arquivo do pacote, e o tema não muda por pacote: vale só o geral. Pura.
 */
export function caminhosDoTema(env: Record<string, string | undefined> = process.env, instancia: unknown = INSTANCIA, geral = CAMINHO_CONFIG_GERAL): string[] {
  const proprio = !instancia && env.ATLAS_CONFIG ? env.ATLAS_CONFIG.replace(/^~(?=\/)/, HOME) : null;
  return proprio && proprio !== geral ? [proprio, geral] : [geral];
}

const avisosDoTema = new Set<string>();
/** Aviso de tema no log uma vez por texto: o tema é lido a cada abertura da Ponte e a cada página de login. */
function avisarTemaUmaVez(texto: string) {
  if (avisosDoTema.has(texto)) return;
  avisosDoTema.add(texto);
  console.warn(texto);
}

/**
 * O tema padrão da instalação (`tema:`), como está escrito, do primeiro arquivo da lista que o
 * declara (caminhosDoTema). Só o formato de id passa; o resto vira null com aviso no log (uma vez).
 * Quem confere se o tema existe e foi aceito é src/temas/servidor.ts (valor desconhecido cai no
 * tema inicial, também com aviso). Lido a cada chamada: mudar o arquivo vale na próxima abertura.
 */
export function lerTemaDaInstalacao(caminhos: string | string[] = caminhosDoTema()): string | null {
  for (const caminho of typeof caminhos === "string" ? [caminhos] : caminhos) {
    let bruto: unknown;
    try { bruto = existsSync(caminho) ? (lerYaml(readFileSync(caminho, "utf8")) ?? {}).tema : undefined; }
    catch (e) { avisarTemaUmaVez(`tema: não consegui ler ${caminho} (${e instanceof Error ? e.message.split("\n")[0] : e}); usando o tema inicial`); return null; }
    if (bruto === undefined || bruto === null || bruto === "") continue;
    if (typeof bruto !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(bruto) || bruto.length > 40) {
      avisarTemaUmaVez(`tema: o valor de tema: em ${caminho} não é um id de tema (letras minúsculas, números e hífen); usando o tema inicial`);
      return null;
    }
    return bruto;
  }
  return null;
}

/** Banco padrão quando o config.env não diz: neutro, para nunca cair num banco de outro sistema. */
export const PADRAO_DB = { database: "atlas", user: "atlas" };

/**
 * Usuário e senha do Postgres. Em instância, SÓ do ~/.config/atlas/secrets-<id>.env (o usuário
 * do pacote, sem superusuário), nunca dos arquivos comuns. Fora de instância, como antes. Pura.
 */
export function credencialDoBanco(instancia: { id: string; banco: string } | null, arquivos: { doPacote: Record<string, string> | null; comuns: Record<string, string | undefined> }): { user: string; password: string } {
  if (instancia) {
    const d = arquivos.doPacote;
    if (!d?.ATLAS_DB_USER || !d?.ATLAS_DB_PASSWORD) {
      throw new Error(`o pacote ${instancia.id} não tem ~/.config/atlas/secrets-${instancia.id}.env com ATLAS_DB_USER e ATLAS_DB_PASSWORD; ative o pacote pela Configuração › Pacotes ou rode: node src/provisionar.ts ${instancia.id}`);
    }
    return { user: d.ATLAS_DB_USER, password: d.ATLAS_DB_PASSWORD };
  }
  const c = arquivos.comuns;
  return { user: c.ATLAS_DB_USER || PADRAO_DB.user, password: c.ATLAS_DB_PASSWORD || c.BOMDIA_DB_PASSWORD || "" };
}

/** Arquivo de segredos do pacote (usuário e senha do banco dele). */
export const segredosDoPacote = (id: string) => join(process.env.ATLAS_SEGREDOS_DIR || join(HOME, ".config", "atlas"), `secrets-${id}.env`);

const CREDENCIAL = credencialDoBanco(INSTANCIA, INSTANCIA
  ? { doPacote: existsSync(segredosDoPacote(INSTANCIA.id)) ? readEnvFile(segredosDoPacote(INSTANCIA.id)) : null, comuns: {} }
  : { doPacote: null, comuns: { ATLAS_DB_USER: get("DB_USER", PADRAO_DB.user), ATLAS_DB_PASSWORD: dbPassword() } });

export const config = {
  root: ROOT,
  paused: existsSync(join(ROOT, "PAUSED")),

  db: {
    host: get("DB_HOST", "127.0.0.1"),
    port: num("DB_PORT", 5432),
    database: INSTANCIA?.banco ?? get("DB_NAME", PADRAO_DB.database),
    user: CREDENCIAL.user,
    password: CREDENCIAL.password,
    schema: get("DB_SCHEMA", "atlas"),
    retentionDays: num("RETENTION_DAYS", 365),
  },


  health: {
    // Amostras de 15 em 15 min: ~200 hosts x ~6 métricas. 30 dias bastam para tendência.
    retentionDays: num("HEALTH_RETENTION_DAYS", 30),
  },



  executor: {
    // sombra (padrão) = só registra o que faria. real = executa as ações liberadas,
    // e só depois da exceção de SSH no CLAUDE.md (decisão do operador).
    modo: get("EXECUTOR_MODO", "sombra"),
    acoes: get("EXECUTOR_ACOES", "").split(",").map((s) => s.trim()).filter(Boolean),
  },


  // Orquestrador (atlas-core). Em container o bind precisa ser 0.0.0.0; a porta
  // publicada é a que a ponte usa (ATLAS_CORE_PORTA_PUBLICA, padrão = a mesma).
  core: {
    port: INSTANCIA?.porta_core ?? num("CORE_PORT", num("AGENTD_PORT", 8789)),
    host: get("CORE_HOST", "127.0.0.1"),
    portaPublica: INSTANCIA?.porta_core ?? num("CORE_PORTA_PUBLICA", num("CORE_PORT", num("AGENTD_PORT", 8789))),
  },

  // Entrada única (plano 4A): a origem pública e se este pacote só atende por ela.
  entrada: {
    origem: (process.env.ATLAS_ENTRADA_ORIGEM || "http://localhost:8780").replace(/\/+$/, ""),
    // Outras origens da entrada (ex.: o Caddy da rede local em https), separadas por vírgula; só https ou loopback.
    extras: String(process.env.ATLAS_ENTRADA_ORIGENS_EXTRAS ?? "").split(",").map((x) => x.trim().replace(/\/+$/, ""))
      .filter((x) => /^https:\/\/[^\s/]+$/.test(x) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(x)),
    atras: INSTANCIA?.atras_da_entrada === true,
  },

  dashboard: {
    port: INSTANCIA?.porta_web ?? num("DASHBOARD_PORT", 8788),
    host: get("DASHBOARD_HOST", "127.0.0.1"),
  },





  agent: {
    apiKey: secrets.ANTHROPIC_API_KEY || tunables.ANTHROPIC_API_KEY || "",
  },
} as const;
