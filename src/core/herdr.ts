/**
 * Assumir uma missão no Herdr (o app desktop, herdr-app, sobre o herdr-core), em vez de
 * copiar o comando de retomada. O atlas-core usa a CLI do app (`herdr-app ls` / `herdr-app do`):
 *  - o espaço é o da pasta da missão (ex.: "cliente-a" para ~/Work/cliente-a);
 *    sem espaço que cubra a pasta, cria o espaço "Atlas";
 *  - uma aba por missão, com nome ("missão 9 · OPS-123"), rodando o agente com a sessão
 *    retomada (`claude --resume <id>`); o agente roda no shell interativo, que fica aberto depois;
 *  - se a aba já existe, só a seleciona.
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
const fazer = (comando: string, args: Record<string, unknown>) => app(["do", comando, JSON.stringify(args)]);

export interface PedidoHerdr { rotulo: string; cwd: string; argv: string[] }

/** Espaço que cobre a pasta (o de pasta mais longa que é prefixo dela), só desta máquina. Um espaço da pasta pessoal inteira é largo demais e não conta. */
export function espacoDaPasta(espacos: Array<{ id: string; name: string; folder: string | null; machine: string | null }>, cwd: string, home = homedir()) {
  const casa = home.replace(/\/$/, "");
  return espacos
    .filter((s) => !s.machine && s.folder && s.folder.replace(/\/$/, "") !== casa && (cwd === s.folder || cwd.startsWith(s.folder.replace(/\/$/, "") + "/")))
    .sort((a, b) => (b.folder?.length ?? 0) - (a.folder?.length ?? 0))[0] ?? null;
}

export async function abrirNoHerdr(p: PedidoHerdr): Promise<{ espaco: string; aba: string | null; reaproveitou: boolean }> {
  let lista: any;
  try { lista = await app(["ls"]); }
  catch (e: any) { throw new Error(`o Herdr não respondeu (a janela está aberta?): ${String(e.stderr || e.message).trim().slice(0, 200)}`); }
  const espacos: any[] = lista?.spaces ?? [];

  // Já aberta? Seleciona o espaço e a aba.
  for (const s of espacos) {
    const t = (s.tabs ?? []).find((x: any) => x.name === p.rotulo);
    if (t) {
      await fazer("space.select", { id: s.id }).catch(() => {});
      await fazer("tab.select", { id: t.id });
      return { espaco: s.name, aba: t.id, reaproveitou: true };
    }
  }

  const alvo = espacoDaPasta(espacos, p.cwd);
  if (!alvo) {
    // Sem espaço desta pasta: um novo com o nome da pasta (do pacote), que as próximas abas daqui reaproveitam.
    const nome = basename(p.cwd) || "Atlas";
    await fazer("space.new", { name: nome, folder: p.cwd, tab: p.rotulo, argv: p.argv });
    return { espaco: nome, aba: null, reaproveitou: false };
  }
  await fazer("space.select", { id: alvo.id }).catch(() => {});
  await fazer("tab.new", { name: p.rotulo, space: alvo.id, folder: p.cwd, argv: p.argv });
  return { espaco: alvo.name, aba: null, reaproveitou: false };
}
