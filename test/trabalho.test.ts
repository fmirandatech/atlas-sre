import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nomeDoRamo, cwdNaCopia, lerWorktrees, criarCopia, descartarCopia, listarCopias, estadoDaCopia, SemGit, MudancaPendente } from "../src/core/trabalho.ts";

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } }).trim();

/** Um remoto (bare) com main e um clone, a "pasta da pessoa". */
function repo(comRemoto = true) {
  const base = mkdtempSync(join(tmpdir(), "trab-"));
  const pessoa = join(base, "projeto"); mkdirSync(pessoa);
  g(pessoa, "init", "-q", "-b", "main"); writeFileSync(join(pessoa, "a.txt"), "1"); mkdirSync(join(pessoa, "svc")); writeFileSync(join(pessoa, "svc", "b.txt"), "2");
  g(pessoa, "add", "."); g(pessoa, "commit", "-qm", "inicio");
  if (comRemoto) {
    const remoto = join(base, "remoto.git"); g(base, "init", "-q", "--bare", "-b", "main", remoto);
    g(pessoa, "remote", "add", "origin", remoto); g(pessoa, "push", "-q", "-u", "origin", "main"); g(pessoa, "remote", "set-head", "origin", "main");
  }
  return { base, pessoa, dir: join(base, "trabalho") };
}

test("nomeDoRamo: slug do título, sem acento, até 40, e sufixo quando já existe", () => {
  assert.equal(nomeDoRamo(7, "Corrigir o Login do Usuário!", []), "atlas/7-corrigir-o-login-do-usuario");
  assert.equal(nomeDoRamo(7, "", []), "atlas/7");
  assert.equal(nomeDoRamo(7, "x".repeat(80), []).length, "atlas/7-".length + 40);
  assert.equal(nomeDoRamo(7, "tarefa", ["atlas/7-tarefa", "atlas/7-tarefa-2"]), "atlas/7-tarefa-3");
});

test("cwdNaCopia: preserva o subcaminho do pacote dentro do repositório", () => {
  assert.equal(cwdNaCopia("/r/proj", "/r/proj", "/c/9"), "/c/9");
  assert.equal(cwdNaCopia("/r/proj/svc/api", "/r/proj", "/c/9"), "/c/9/svc/api");
});

test("lerWorktrees: caminho, branch e se é a principal", () => {
  const t = "worktree /r/proj\nHEAD abc\nbranch refs/heads/main\n\nworktree /c/9\nHEAD def\nbranch refs/heads/atlas/9-x\n\nworktree /c/10\nHEAD 123\ndetached\n";
  assert.deepEqual(lerWorktrees(t), [{ caminho: "/r/proj", ramo: "main" }, { caminho: "/c/9", ramo: "atlas/9-x" }, { caminho: "/c/10", ramo: null }]);
});

test("criarCopia: branch novo a partir do origin/main, fora da pasta da pessoa, que fica intacta; idempotente", async () => {
  const { pessoa, dir } = repo();
  writeFileSync(join(pessoa, "a.txt"), "mudança não commitada da pessoa");
  g(pessoa, "checkout", "-q", "-b", "minha-feature");
  const c = await criarCopia({ pasta: pessoa, missaoId: 9, titulo: "Nova tela", dir });
  assert.equal(c.ramo, "atlas/9-nova-tela");
  assert.equal(c.base, "origin/main");
  assert.equal(c.copia, join(dir, "9")); assert.equal(c.cwd, c.copia);
  assert.equal(readFileSync(join(c.copia, "a.txt"), "utf8"), "1");
  assert.equal(g(pessoa, "branch", "--show-current"), "minha-feature");
  assert.equal(readFileSync(join(pessoa, "a.txt"), "utf8"), "mudança não commitada da pessoa");
  assert.equal(g(pessoa, "status", "--porcelain"), "M a.txt");
  const de_novo = await criarCopia({ pasta: pessoa, missaoId: 9, titulo: "Nova tela", dir });
  assert.deepEqual(de_novo, c);
});

test("criarCopia: pacote em subdiretório, branch repetido e sem remoto", async () => {
  const { pessoa, dir } = repo(false);
  g(pessoa, "branch", "atlas/3-x");
  const c = await criarCopia({ pasta: join(pessoa, "svc"), missaoId: 3, titulo: "x", dir });
  assert.equal(c.ramo, "atlas/3-x-2");
  assert.equal(c.base, "HEAD"); assert.equal(c.remoto, false);
  assert.equal(c.cwd, join(c.copia, "svc"));
  assert.ok(existsSync(join(c.cwd, "b.txt")));
});

test("criarCopia: pasta sem git lança SemGit", async () => {
  const p = mkdtempSync(join(tmpdir(), "semgit-"));
  await assert.rejects(criarCopia({ pasta: p, missaoId: 1, titulo: "x", dir: join(p, "t") }), SemGit);
});

test("estado, lista e descarte: mudança pendente exige forcar; o branch local some", async () => {
  const { pessoa, dir } = repo();
  const c = await criarCopia({ pasta: pessoa, missaoId: 5, titulo: "y", dir });
  assert.deepEqual((await listarCopias(pessoa, dir)).map((x) => [x.missao, x.ramo]), [[5, "atlas/5-y"]]);
  assert.equal((await estadoDaCopia(c.copia)).pendente, false);
  writeFileSync(join(c.copia, "novo.txt"), "x");
  assert.equal((await estadoDaCopia(c.copia)).pendente, true);
  await assert.rejects(descartarCopia(pessoa, c.copia, c.ramo, false), MudancaPendente);
  await descartarCopia(pessoa, c.copia, c.ramo, true);
  assert.ok(!existsSync(c.copia));
  assert.equal(g(pessoa, "branch", "--list", "atlas/*"), "");
  assert.deepEqual(await listarCopias(pessoa, dir), []);
});

test("copiaDaRodada: só para agente com trabalho em cópia; grava a pasta e o branch; reaproveita", async () => {
  const { copiaDaRodada } = await import("../src/core/trabalho.ts");
  const chamadas: any[] = [], gravadas: any[] = [];
  const deps = {
    criar: async (o: any) => { chamadas.push(o); return { copia: "/c/4", cwd: "/c/4/svc", ramo: "atlas/4-x", base: "origin/main", raiz: "/r", remoto: true }; },
    gravar: async (id: number, c: any) => { gravadas.push([id, c.copia, c.ramo]); },
    pasta: "/r/svc", dir: "/c",
  };
  assert.equal(await copiaDaRodada({ id: 4, titulo: "x" }, { trabalho: undefined }, deps), undefined);
  assert.equal(chamadas.length, 0);
  assert.equal(await copiaDaRodada({ id: 4, titulo: "x" }, { trabalho: "copia" }, deps), "/c/4/svc");
  assert.deepEqual(chamadas[0], { pasta: "/r/svc", missaoId: 4, titulo: "x", dir: "/c" });
  assert.deepEqual(gravadas, [[4, "/c/4", "atlas/4-x"]]);
  await copiaDaRodada({ id: 4, titulo: "x", pasta_trabalho: "/c/4", ramo: "atlas/4-x" }, { trabalho: "copia" }, deps);
  assert.equal(gravadas.length, 1, "já gravada: não grava de novo");
});

test("mrDoRamo: estado comum do GitHub e do GitLab", async () => {
  const { mrDoRamo, deveLimpar } = await import("../src/core/trabalho.ts");
  assert.equal(mrDoRamo("github", []), null);
  assert.deepEqual(mrDoRamo("github", [{ number: 3, url: "u3", state: "MERGED" }]), { numero: 3, url: "u3", estado: "aceito" });
  assert.deepEqual(mrDoRamo("github", [{ number: 4, url: "u4", state: "OPEN" }]), { numero: 4, url: "u4", estado: "aberto" });
  assert.deepEqual(mrDoRamo("gitlab", [{ iid: 9, web_url: "w9", state: "closed" }]), { numero: 9, url: "w9", estado: "fechado" });
  assert.deepEqual(mrDoRamo("gitlab", [{ iid: 9, web_url: "w9", state: "closed" }, { iid: 10, web_url: "w10", state: "opened" }]), { numero: 10, url: "w10", estado: "aberto" });
});

// ---- correções da revisão final ----
test("revisão: nome do branch também evita os branches remotos atlas/*", async () => {
  const { pessoa, dir } = repo();
  g(pessoa, "branch", "atlas/3-x"); g(pessoa, "push", "-q", "origin", "atlas/3-x"); g(pessoa, "branch", "-D", "atlas/3-x");
  const c = await criarCopia({ pasta: pessoa, missaoId: 3, titulo: "x", dir });
  assert.equal(c.ramo, "atlas/3-x-2");
});

test("revisão: commits não publicados contam; descartar sem forcar recusa; publicado, descarta", async () => {
  const { pessoa, dir } = repo();
  const c = await criarCopia({ pasta: pessoa, missaoId: 6, titulo: "z", dir });
  writeFileSync(join(c.copia, "n.txt"), "x"); g(c.copia, "add", "."); g(c.copia, "commit", "-qm", "trabalho do agente");
  const e = await estadoDaCopia(c.copia, undefined, c.ramo);
  assert.equal(e.pendente, false); assert.equal(e.naoPublicados, 1);
  await assert.rejects(descartarCopia(pessoa, c.copia, c.ramo, false), MudancaPendente);
  assert.ok(existsSync(c.copia));
  g(c.copia, "push", "-q", "origin", c.ramo);
  assert.equal((await estadoDaCopia(c.copia, undefined, c.ramo)).naoPublicados, 0);
  await descartarCopia(pessoa, c.copia, c.ramo, false);
  assert.ok(!existsSync(c.copia));
});

test("revisão: deveLimpar nunca com missão em andamento, mudança pendente ou commit não publicado", async () => {
  const { deveLimpar } = await import("../src/core/trabalho.ts");
  const base = { pendente: false, naoPublicados: 0, emAndamento: false };
  assert.equal(deveLimpar({ estado: "aceito" }, base), true);
  assert.equal(deveLimpar({ estado: "aceito" }, { ...base, emAndamento: true }), false);
  assert.equal(deveLimpar({ estado: "aceito" }, { ...base, naoPublicados: 2 }), false);
  assert.equal(deveLimpar({ estado: "fechado" }, { ...base, pendente: true }), false);
  assert.equal(deveLimpar({ estado: "aberto" }, base), false);
  assert.equal(deveLimpar(null, base), false);
});

test("revisão: pasta do pacote que não existe na cópia falha com o motivo", async () => {
  const { pessoa, dir } = repo();
  mkdirSync(join(pessoa, "so-local")); writeFileSync(join(pessoa, "so-local", "x.txt"), "x");
  await assert.rejects(criarCopia({ pasta: join(pessoa, "so-local"), missaoId: 8, titulo: "x", dir }), /não existe no branch/);
});

test("revisão: cópia registrada que sumiu do disco é recriada; settings.local.json do Claude fica fora do git", async () => {
  const { pessoa, dir } = repo();
  const c = await criarCopia({ pasta: pessoa, missaoId: 11, titulo: "w", dir });
  const { rmSync } = await import("node:fs"); rmSync(c.copia, { recursive: true, force: true });
  const d = await criarCopia({ pasta: pessoa, missaoId: 11, titulo: "w", dir });
  assert.ok(existsSync(d.copia));
  assert.match(readFileSync(join(pessoa, ".git", "info", "exclude"), "utf8"), /^\.claude\/settings\.local\.json$/m);
});

test("revisão: assumir no terminal usa a cópia da missão, com o subcaminho do pacote", async () => {
  const { cwdDaMissao } = await import("../src/core/trabalho.ts");
  const { motorClaude: claude } = await import("../src/core/motores/claude.ts");
  const { pessoa, dir } = repo();
  const c = await criarCopia({ pasta: join(pessoa, "svc"), missaoId: 21, titulo: "t", dir });
  assert.equal(cwdDaMissao(join(pessoa, "svc"), c.copia), join(c.copia, "svc"));
  assert.equal(cwdDaMissao(join(pessoa, "svc"), null), null);
  assert.equal(claude.comandoTerminal!("abc", "/c/21/svc"), "cd '/c/21/svc' && claude --resume abc");
});
