/**
 * "Assumir a sessão" de uma missão: onde o operador continua a conversa do agente.
 * Configurável em atlas.config.yaml, seção `assumir` (estação Configuração › Atlas):
 *   herdr          aba nova no Herdr app, no espaço da pasta; fechado, abre antes (ver herdr.ts)
 *   terminal       janela nova do terminal escolhido (o padrão do sistema ou um da lista)
 *   tmux           janela nova numa sessão tmux (criada se não existir)
 *   personalizado  um comando com {cmd} {cwd} {titulo} {sessao}
 *   copiar         só copia o comando (nada é aberto pelo core)
 * Lido a cada clique: mudar o modo não exige reiniciar o atlas-core.
 * Só o operador dispara (rota com Origin do painel).
 */
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { lerConfiguracao, CAMINHO_CONFIG, gravarSecao } from "./configuracao.ts";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml, parseDocument } from "yaml";
import { ROOT } from "../config.ts";
import { abrirNoHerdr } from "./herdr.ts";

const pexec = promisify(execFile);

export type Modo = "herdr" | "terminal" | "tmux" | "personalizado" | "copiar";
export interface ConfigAssumir { modo: Modo; terminal: string; tmux_sessao: string; comando: string }
export const PADRAO_ASSUMIR: ConfigAssumir = { modo: "copiar", terminal: "padrao", tmux_sessao: "atlas", comando: "" };

/** O que abrir: o comando de shell completo (com cd) e, para o Herdr, o programa e argumentos. */
export interface Sessao { cmd: string; cwd: string; titulo: string; sessao: string; argv: string[] }

/** `cmd` e depois um shell, para a janela não fechar quando o agente sair. */
const comShell = (cmd: string) => `${cmd}; exec "\${SHELL:-bash}" -l`;

export const TERMINAIS: Record<string, { nome: string; bin: string; argv: (s: Sessao) => string[] }> = {
  padrao: { nome: "terminal padrão do sistema (xdg-terminal-exec)", bin: "xdg-terminal-exec", argv: (s) => ["xdg-terminal-exec", "bash", "-lc", comShell(s.cmd)] },
  foot: { nome: "foot", bin: "foot", argv: (s) => ["foot", "--title", s.titulo, "--working-directory", s.cwd, "bash", "-lc", comShell(s.cmd)] },
  ghostty: { nome: "Ghostty", bin: "ghostty", argv: (s) => ["ghostty", `--title=${s.titulo}`, `--working-directory=${s.cwd}`, "-e", "bash", "-lc", comShell(s.cmd)] },
  kitty: { nome: "kitty", bin: "kitty", argv: (s) => ["kitty", "--title", s.titulo, "--directory", s.cwd, "bash", "-lc", comShell(s.cmd)] },
  alacritty: { nome: "Alacritty", bin: "alacritty", argv: (s) => ["alacritty", "--title", s.titulo, "--working-directory", s.cwd, "-e", "bash", "-lc", comShell(s.cmd)] },
  wezterm: { nome: "WezTerm", bin: "wezterm", argv: (s) => ["wezterm", "start", "--cwd", s.cwd, "--", "bash", "-lc", comShell(s.cmd)] },
  "gnome-terminal": { nome: "GNOME Terminal", bin: "gnome-terminal", argv: (s) => ["gnome-terminal", `--title=${s.titulo}`, `--working-directory=${s.cwd}`, "--", "bash", "-lc", comShell(s.cmd)] },
  konsole: { nome: "Konsole", bin: "konsole", argv: (s) => ["konsole", "--workdir", s.cwd, "-e", "bash", "-lc", comShell(s.cmd)] },
};

const aspas = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Valida a seção `assumir` vinda da tela. Pura, testada. */
export function validarAssumir(b: any): ConfigAssumir {
  const modo = String(b?.modo ?? "") as Modo;
  if (!["herdr", "terminal", "tmux", "personalizado", "copiar"].includes(modo)) throw new Error("modo desconhecido");
  const terminal = String(b?.terminal ?? "padrao");
  if (!TERMINAIS[terminal]) throw new Error(`terminal desconhecido: ${terminal}`);
  const tmux_sessao = String(b?.tmux_sessao ?? "atlas").trim() || "atlas";
  if (!/^[A-Za-z0-9_.-]{1,40}$/.test(tmux_sessao)) throw new Error("nome da sessão tmux: letras, números, ponto, hífen ou sublinhado");
  const comando = String(b?.comando ?? "").trim();
  if (/[\r\n]/.test(comando) || comando.length > 400) throw new Error("o comando personalizado precisa ser uma linha só (até 400 caracteres)");
  if (modo === "personalizado" && !comando.includes("{cmd}")) throw new Error("o comando personalizado precisa ter {cmd} (o comando que retoma a sessão)");
  return { modo, terminal, tmux_sessao, comando };
}

/**
 * A sessão assumida continua sendo a conversa de uma missão deste pacote, e o Atlas pode retomá-la depois. Com
 * ATLAS_SESSAO_PACOTE, o programa atlas (src/cli/ferramentas.ts) só deixa ela ler o próprio pacote. Puras.
 */
const idDoPacote = (p: string) => { if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(p)) throw new Error(`id de pacote inválido: ${p}`); return p; };
export function argvComPacote(argv: string[], pacote: string | null | undefined): string[] {
  return pacote ? ["env", `ATLAS_SESSAO_PACOTE=${idDoPacote(pacote)}`, ...argv] : argv;
}
export function cmdComPacote(cmd: string, pacote: string | null | undefined): string {
  return pacote ? cmd.replace(/(^|&& )claude /, `$1ATLAS_SESSAO_PACOTE=${idDoPacote(pacote)} claude `) : cmd;
}

/** Comando personalizado com os marcadores trocados (cada valor entre aspas simples). Pura, testada. */
export function montarPersonalizado(modelo: string, s: Sessao): string {
  return modelo.replace(/\{(cmd|cwd|titulo|sessao)\}/g, (_, k: keyof Sessao) => aspas(k === "cmd" ? comShell(s.cmd) : String(s[k])));
}

/** O terminal é escolha da pessoa e da máquina: o do pacote, se ele escolheu; senão o geral (atlas.config.yaml); senão copiar. Pura. */
export function escolherAssumir(doPacote: Partial<ConfigAssumir> | undefined, geral: Partial<ConfigAssumir> | undefined): ConfigAssumir {
  return { ...PADRAO_ASSUMIR, ...(doPacote?.modo ? doPacote : geral ?? {}) };
}

/** O atlas.config.yaml geral (o das escolhas da pessoa nesta máquina, como o terminal). */
export const CAMINHO_GERAL = join(ROOT, "atlas.config.yaml");

/** Grava o terminal no arquivo geral e tira a escolha do arquivo do pacote, se houver: o geral passa a valer em todos. */
export function gravarAssumir(v: ConfigAssumir, pacote = CAMINHO_CONFIG, geral = CAMINHO_GERAL): void {
  gravarSecao("assumir", v, geral);
  if (pacote !== geral && existsSync(pacote)) {
    const doc = parseDocument(readFileSync(pacote, "utf8"));
    if (doc.has("assumir")) {
      // O comentário preso à chave que sai (o do topo do arquivo, por exemplo) passa para a seguinte.
      const itens: any[] = (doc.contents as any)?.items ?? [];
      const i = itens.findIndex((it) => String(it.key?.value ?? it.key) === "assumir");
      const comentario = itens[i]?.key?.commentBefore;
      doc.delete("assumir");
      if (comentario) { const prox = itens[i] ?? null; if (prox?.key) prox.key.commentBefore = [comentario, prox.key.commentBefore].filter(Boolean).join("\n"); else doc.commentBefore = [doc.commentBefore, comentario].filter(Boolean).join("\n"); }
      writeFileSync(pacote, String(doc));
    }
  }
}

export function configAssumir(): ConfigAssumir {
  const bruto = (arq: string) => { try { return existsSync(arq) ? (parseYaml(readFileSync(arq, "utf8")) ?? {}).assumir : undefined; } catch { return undefined; } };
  const geral = CAMINHO_GERAL;
  return escolherAssumir(CAMINHO_CONFIG !== geral ? bruto(CAMINHO_CONFIG) : (lerConfiguracao() as any).assumir, bruto(geral));
}

export function rotuloDoModo(c: ConfigAssumir = configAssumir()): string {
  return c.modo === "herdr" ? "assumir no Herdr" : c.modo === "terminal" ? `assumir no ${c.terminal === "padrao" ? "terminal" : TERMINAIS[c.terminal]?.nome ?? "terminal"}`
    : c.modo === "tmux" ? "assumir no tmux" : c.modo === "personalizado" ? "assumir a sessão" : "copiar comando";
}

const tem = async (bin: string) => { try { await pexec("bash", ["-lc", `command -v ${aspas(bin)}`], { timeout: 4000 }); return true; } catch { return false; } };

/** O que existe nesta máquina, para a tela de configuração. */
export async function opcoesNestaMaquina() {
  const terminais = await Promise.all(Object.entries(TERMINAIS).map(async ([id, t]) => ({ id, nome: t.nome, instalado: await tem(t.bin) })));
  return { herdr: await tem("herdr-app"), tmux: await tem("tmux"), terminais };
}

/** Programa solto do atlas-core (a janela continua aberta se o core reiniciar). */
function soltar(argv: string[], cwd: string) {
  const p = spawn(argv[0], argv.slice(1), { cwd, detached: true, stdio: "ignore", env: process.env });
  p.on("error", () => { /* o erro de "não achei o programa" sobe pela checagem antes */ });
  p.unref();
}

export async function assumir(s: Sessao, c: ConfigAssumir = configAssumir()): Promise<{ modo: Modo; mensagem: string }> {
  switch (c.modo) {
    case "herdr": {
      const r = await abrirNoHerdr({ rotulo: s.titulo, cwd: s.cwd, argv: s.argv });
      const antes = r.abriuJanela ? "O Herdr estava fechado e eu o abri. " : "";
      return { modo: c.modo, mensagem: antes + (r.reaproveitou ? `Já estava aberta no Herdr (espaço ${r.espaco}): selecionei a aba.`
        : `Aberta no Herdr, no espaço ${r.espaco}. Se o agente fizer alguma pergunta ao abrir, responda na aba.`) };
    }
    case "terminal": {
      const t = TERMINAIS[c.terminal] ?? TERMINAIS.padrao;
      if (!(await tem(t.bin))) throw new Error(`${t.nome} não está instalado (${t.bin}); escolha outro em Configuração › Atlas`);
      soltar(t.argv(s), s.cwd);
      return { modo: c.modo, mensagem: `Abri uma janela do ${t.nome}.` };
    }
    case "tmux": {
      if (!(await tem("tmux"))) throw new Error("tmux não está instalado");
      const alvo = c.tmux_sessao;
      const existe = await pexec("tmux", ["has-session", "-t", alvo]).then(() => true, () => false);
      if (existe) await pexec("tmux", ["new-window", "-t", `${alvo}:`, "-n", s.titulo, "-c", s.cwd, comShell(s.cmd)]);
      else await pexec("tmux", ["new-session", "-d", "-s", alvo, "-n", s.titulo, "-c", s.cwd, comShell(s.cmd)]);
      const clientes = (await pexec("tmux", ["list-clients", "-t", alvo]).then((r) => r.stdout.trim(), () => "")).length > 0;
      return { modo: c.modo, mensagem: clientes ? `Janela nova "${s.titulo}" na sessão tmux ${alvo}.` : `Janela nova na sessão tmux ${alvo}, que não está aberta em nenhum terminal: rode tmux attach -t ${alvo}.` };
    }
    case "personalizado": {
      soltar(["bash", "-lc", montarPersonalizado(c.comando, s)], s.cwd);
      return { modo: c.modo, mensagem: "Rodei o comando personalizado." };
    }
    default:
      return { modo: "copiar", mensagem: "Este Atlas está configurado para só copiar o comando." };
  }
}
