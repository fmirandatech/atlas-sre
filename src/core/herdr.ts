/**
 * Assumir uma missão no Herdr (o app desktop, herdr-app, sobre o herdr-core), em vez de
 * copiar o comando de retomada. O atlas-core usa a CLI do app (`herdr-app ls` / `herdr-app do`):
 *  - o espaço é o da pasta da missão (ex.: "cliente-a" para ~/Work/cliente-a);
 *    sem espaço que cubra a pasta, cria o espaço "Atlas";
 *  - uma aba por missão, com nome ("missão 9 · OPS-123"), rodando o agente com a sessão
 *    retomada (`claude --resume <id>`); o agente roda no shell interativo, que fica aberto depois;
 *  - se a aba já existe, só a seleciona;
 *  - se a janela do Herdr está fechada, abre a janela antes (na tela da máquina onde o Atlas roda).
 * Pergunta do agente na inicialização (ex.: confiar na pasta) aparece na aba como "blocked":
 * quem responde é o operador. Só o operador dispara (rota com Origin do painel).
 *
 * Obs.: a CLI `herdr` (0.9) fala com outro servidor (o antigo, sem janela). Não usar aqui.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { basename } from "node:path";

const pexec = promisify(execFile);

async function app(args: string[], timeout = 15_000): Promise<any> {
  const { stdout } = await pexec("herdr-app", args, { timeout, maxBuffer: 8 * 1024 * 1024 });
  const t = stdout.trim();
  try { return t ? JSON.parse(t) : null; } catch { return t; }
}

// ---- a janela fechada ----------------------------------------------------------------------

/** O `herdr-app ls` falhou porque não há janela aberta? (Outro erro não se resolve abrindo uma.) Pura. */
const janelaFechada = (e: any) => /no Herdr window/i.test(String(e?.stderr || e?.message || ""));

/** Há tela no ambiente do systemd do usuário (a saída de `systemctl --user show-environment`)? Pura. */
export const temTela = (ambiente: string) => /^(DISPLAY|WAYLAND_DISPLAY)=./m.test(ambiente);

/**
 * Como abrir a janela. Pura. Pelo systemd do usuário, e não como filha do atlas-core: o serviço pode ter
 * subido antes da sessão gráfica (sem DISPLAY), e uma janela filha dele cairia quando ele reiniciasse.
 * KillMode=process: fechar a janela não derruba o herdr-core que ela iniciou, onde vivem os terminais.
 */
export function argvDaJanela(programa: string, unidade: string, casa = process.env.HERDR_APP_HOME): string[] {
  return ["systemd-run", "--user", "--collect", "--quiet", `--unit=${unidade}`, "-p", "KillMode=process",
    ...(casa ? [`--setenv=HERDR_APP_HOME=${casa}`] : []), programa];
}

/** A linha que explica a queda, na saída do programa. Pura. */
export function motivoDaQueda(registro: string): string {
  const linhas = registro.split("\n").map((l) => l.trim()).filter((l) => l && !/^thread '.*panicked at|^note: run with|^stack backtrace/.test(l));
  return linhas.at(-1)?.slice(0, 200) ?? "sem mensagem de erro";
}

/** O que toca o mundo de fora, para os testes trocarem. */
export interface DepsHerdr {
  app(args: string[]): Promise<any>;
  telaGrafica(): Promise<boolean>;
  /** Abre a janela e devolve o nome da unidade. */
  lancar(): Promise<string>;
  /** null enquanto a janela roda; o motivo, se ela já terminou. */
  fimDaJanela(unidade: string): Promise<string | null>;
  esperar(ms: number): Promise<void>;
}

const systemctl = (args: string[]) => pexec("systemctl", ["--user", ...args], { timeout: 5000 }).then((r) => r.stdout, (e) => String(e.stdout ?? ""));
const DEPS: DepsHerdr = {
  app,
  telaGrafica: async () => temTela(await systemctl(["show-environment"])),
  lancar: async () => {
    const programa = (await pexec("bash", ["-c", "command -v herdr-app"], { timeout: 4000 })).stdout.trim();
    const unidade = `atlas-herdr-${Date.now()}`;
    const [bin, ...args] = argvDaJanela(programa, unidade);
    await pexec(bin, args, { timeout: 10_000 });
    return unidade;
  },
  fimDaJanela: async (unidade) => {
    if (/^(active|activating|reloading)/.test(await systemctl(["is-active", unidade]))) return null;
    return motivoDaQueda(await pexec("journalctl", ["--user", `_SYSTEMD_USER_UNIT=${unidade}.service`, "-o", "cat", "-n", "20", "--no-pager"], { timeout: 5000 }).then((r) => r.stdout, () => ""));
  },
  esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)),
};

const ESPERA_MS = 500, TENTATIVAS = 40; // 20 s

async function abrirJanela(d: DepsHerdr): Promise<void> {
  if (!(await d.telaGrafica())) {
    throw new Error("o Herdr está fechado e não há nenhuma sessão gráfica aberta na máquina onde o Atlas roda. Faça login na tela dela, ou escolha \"Só copiar\" ou tmux em Configuração › Atlas");
  }
  const unidade = await d.lancar();
  for (let i = 0; i < TENTATIVAS; i++) {
    await d.esperar(ESPERA_MS);
    if (await d.app(["ls"]).then(() => true, () => false)) return;
    const motivo = await d.fimDaJanela(unidade);
    if (motivo) throw new Error(`abri o Herdr, mas ele fechou logo em seguida: ${motivo}`);
  }
  throw new Error("abri o Herdr, mas a janela ainda não respondeu. Espere ela carregar e clique de novo");
}

// Dois cliques seguidos com a janela fechada esperam a mesma abertura.
let abrindo: Promise<void> | null = null;

/** Os espaços do Herdr; com a janela fechada, abre a janela antes. */
async function lerEspacos(d: DepsHerdr): Promise<{ espacos: any[]; abriuJanela: boolean }> {
  try { return { espacos: (await d.app(["ls"]))?.spaces ?? [], abriuJanela: false }; }
  catch (e: any) {
    if (e?.code === "ENOENT") throw new Error("o Herdr não está instalado nesta máquina (não achei o herdr-app); escolha outro em Configuração › Atlas");
    if (!janelaFechada(e)) throw new Error(`o Herdr não respondeu: ${String(e.stderr || e.message).trim().slice(0, 200)}`);
  }
  abrindo ??= abrirJanela(d).finally(() => { abrindo = null; });
  await abrindo;
  return { espacos: (await d.app(["ls"]))?.spaces ?? [], abriuJanela: true };
}

export interface PedidoHerdr { rotulo: string; cwd: string; argv: string[] }

/** Espaço que cobre a pasta (o de pasta mais longa que é prefixo dela), só desta máquina. Um espaço da pasta pessoal inteira é largo demais e não conta. */
export function espacoDaPasta(espacos: Array<{ id: string; name: string; folder: string | null; machine: string | null }>, cwd: string, home = homedir()) {
  const casa = home.replace(/\/$/, "");
  return espacos
    .filter((s) => !s.machine && s.folder && s.folder.replace(/\/$/, "") !== casa && (cwd === s.folder || cwd.startsWith(s.folder.replace(/\/$/, "") + "/")))
    .sort((a, b) => (b.folder?.length ?? 0) - (a.folder?.length ?? 0))[0] ?? null;
}

export async function abrirNoHerdr(p: PedidoHerdr, d: DepsHerdr = DEPS): Promise<{ espaco: string; aba: string | null; reaproveitou: boolean; abriuJanela: boolean }> {
  const { espacos, abriuJanela } = await lerEspacos(d);
  const fazer = (comando: string, args: Record<string, unknown>) => d.app(["do", comando, JSON.stringify(args)]);

  // Já aberta? Seleciona o espaço e a aba.
  for (const s of espacos) {
    const t = (s.tabs ?? []).find((x: any) => x.name === p.rotulo);
    if (t) {
      await fazer("space.select", { id: s.id }).catch(() => {});
      await fazer("tab.select", { id: t.id });
      return { espaco: s.name, aba: t.id, reaproveitou: true, abriuJanela };
    }
  }

  const alvo = espacoDaPasta(espacos, p.cwd);
  if (!alvo) {
    // Sem espaço desta pasta: um novo com o nome da pasta (do pacote), que as próximas abas daqui reaproveitam.
    const nome = basename(p.cwd) || "Atlas";
    await fazer("space.new", { name: nome, folder: p.cwd, tab: p.rotulo, argv: p.argv });
    return { espaco: nome, aba: null, reaproveitou: false, abriuJanela };
  }
  await fazer("space.select", { id: alvo.id }).catch(() => {});
  await fazer("tab.new", { name: p.rotulo, space: alvo.id, folder: p.cwd, argv: p.argv });
  return { espaco: alvo.name, aba: null, reaproveitou: false, abriuJanela };
}
