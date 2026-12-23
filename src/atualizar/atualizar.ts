/**
 * Updates this installation to a signed release. Up to "copiando", Atlas keeps running and a failure changes
 * nothing. From "trocando" on, any failure brings the previous version back. The database backup is never
 * restored by itself: the previous version runs on the newer schema, which only gains tables and columns.
 */
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { compararVersoes } from "../entrada/versoes.ts";
import { lerManifesto, nodeServe, precisaDoTerminal, type Pedido } from "./regras.ts";
import { PASTAS, conferirNoAr, desfazer, desmarcar, git, guardarSaida, lerMarca, marcar, mudarEstado, pastaDasUnits, pastaDeTrabalho, systemctl, type Maquina } from "./troca.ts";

export interface Ambiente extends Maquina {
  raiz: string; node: string; npm: string; versaoDoNode: string;
  /** Where the code comes from (a git address), and how to get a file attached to the release. */
  git: string; baixar: (nome: string, versao: string) => Promise<Buffer>;
  /** The local ports of these units. */
  portas: (units: string[]) => number[];
}

const MINUTO = 60_000;
const ALVO = "refs/atlas/alvo";

export function lerEnv(arq: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of existsSync(arq) ? readFileSync(arq, "utf8").split("\n") : []) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)=(.*)$/.exec(l);
    if (m) out[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  }
  return out;
}

interface Banco { id: string; nome: string; env: Record<string, string>; args: string[] }
/** The databases of the installation, each one with its own user, which is its owner. */
function bancos(a: Ambiente): Banco[] {
  const cfg = join(a.home, ".config", "atlas"), geral = lerEnv(join(a.raiz, "config.env"));
  return readdirSync(cfg).flatMap((f) => {
    const id = /^secrets-(.+)\.env$/.exec(f)?.[1];
    if (!id || id === "admin") return [];
    const s = lerEnv(join(cfg, f)), nome = s.ATLAS_DB_USER;
    if (!nome || !s.ATLAS_DB_PASSWORD) return [];
    return [{ id, nome, env: { PGPASSWORD: s.ATLAS_DB_PASSWORD, PGCONNECT_TIMEOUT: "10" }, args: ["-h", geral.ATLAS_DB_HOST || "127.0.0.1", "-p", geral.ATLAS_DB_PORT || "5432", "-U", nome, "-w"] }];
  });
}

interface Unit { nome: string; ativa: string; sub: string }
/** The Atlas units that are up: the ones with a file from the installer, without the updater's own. */
async function units(a: Ambiente): Promise<Unit[]> {
  const s = await systemctl(a, "list-units", "atlas-*", "--state=active,activating,reloading", "--no-legend", "--plain", "--no-pager");
  return s.split("\n").map((l) => l.trim().split(/\s+/)).filter((c) => /^atlas-.+\.(service|timer|path)$/.test(c[0]) && !/^atlas-(atualizar|provisionar)/.test(c[0])
    && existsSync(join(pastaDasUnits(a.home), c[0].replace(/@.*(\.\w+)$/, "@$1"))))
    .map((c) => ({ nome: c[0], ativa: c[2], sub: c[3] }));
}

async function missoes(a: Ambiente, us: Unit[]): Promise<number> {
  let n = 0;
  for (const b of bancos(a)) {
    if (!us.some((u) => u.nome === `atlas-core@${b.id}.service`)) continue;
    n += Number(await a.rodar("psql", [...b.args, "-d", b.nome, "-XAtq", "-c", "SELECT count(*) FROM atlas.missoes WHERE estado IN ('rodando','aguardando') AND fase IS DISTINCT FROM 'plano-pronto'"], { env: b.env }));
  }
  return n;
}
const emAndamento = (n: number) => `há ${n} ${n === 1 ? "missão" : "missões"} em andamento, e a atualização reinicia os serviços`;

/** Fetches the version and proves where it came from. Returns its commit and the folder with its files, still to be built. */
async function baixar(a: Ambiente, versao: string): Promise<{ commit: string; preparo: string }> {
  const nome = `atlas-sre-v${versao}.txt`, tmp = mkdtempSync(join(tmpdir(), "atlas-atualizar-"));
  try {
    let texto: Buffer, assinatura: Buffer;
    try { [texto, assinatura] = await Promise.all([a.baixar(nome, versao), a.baixar(`${nome}.sig`, versao)]); }
    catch (e: any) { throw new Error(`não consegui baixar a assinatura da versão ${versao}: ${e.message}`); }
    writeFileSync(join(tmp, nome), texto); writeFileSync(join(tmp, `${nome}.sig`), assinatura);
    // The keys come from the installed version, never from the one being installed.
    const chaves = join(a.raiz, "deploy", "release-signers");
    if (!existsSync(chaves) || !/^[^#\s]/m.test(readFileSync(chaves, "utf8"))) throw new Error("esta versão do Atlas ainda não traz a chave que confere as próximas; atualize pelo terminal, com git pull e ./instalar.sh");
    await a.rodar("sh", ["-c", 'exec ssh-keygen -Y verify -f "$1" -I atlas-release -n atlas-release -s "$2.sig" < "$2"', "sh", chaves, join(tmp, nome)])
      .catch((e) => { throw new Error(`a assinatura da versão ${versao} não confere, e por isso ela não foi instalada (${e.message})`); });
    const m = lerManifesto(texto.toString("utf8"));
    if (m.versao !== versao) throw new Error(`o arquivo assinado é de outra versão (${m.versao})`);

    await git(a, a.raiz, ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", a.git, `+refs/tags/v${versao}:${ALVO}`], 10 * MINUTO);
    const commit = (await git(a, a.raiz, ["rev-parse", "--verify", `${ALVO}^{commit}`])).trim();
    if (commit !== m.commit) throw new Error("o código publicado não é o que foi assinado");
    const tar = join(tmp, "codigo.tar");
    await git(a, a.raiz, ["archive", "--format=tar", "-o", tar, commit]);
    if (createHash("sha256").update(readFileSync(tar)).digest("hex") !== m.hash) throw new Error("o conteúdo da versão não é o que foi assinado");
    const preparo = join(pastaDeTrabalho(a.raiz), "preparo");
    mkdirSync(preparo, { recursive: true });
    await a.rodar("tar", ["-xf", tar, "-C", preparo]);
    return { commit, preparo };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/** Reasons not to put this version over this folder. */
async function conferirPasta(a: Ambiente, de: string, commit: string, versaoDe: string, versaoPara: string, preparo: string): Promise<void> {
  await git(a, a.raiz, ["merge-base", "--is-ancestor", de, commit]).catch(() => { throw new Error("esta pasta tem commits que não estão na versão publicada; atualize pelo terminal"); });
  const novos = (await git(a, a.raiz, ["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", de, commit])).split("\0").filter(Boolean);
  const noCaminho = novos.find((f) => existsSync(join(a.raiz, f)));
  if (noCaminho) throw new Error(`a versão nova traz o arquivo ${noCaminho}, e já existe um seu com esse nome na pasta do Atlas; mude o nome dele e tente de novo`);
  const pj = JSON.parse(readFileSync(join(preparo, "package.json"), "utf8"));
  if (pj.version !== versaoPara) throw new Error(`o código assinado diz ser a versão ${pj.version}, não a ${versaoPara}`);
  if (!nodeServe(pj.engines?.node, a.versaoDoNode)) throw new Error("esta versão precisa de um Node mais novo; atualize pelo terminal, com git pull e ./instalar.sh");
  if (precisaDoTerminal(pj.atlas?.pelo_terminal, versaoDe, versaoPara)) throw new Error("esta versão muda algo que precisa do sudo; atualize pelo terminal, com git pull e ./instalar.sh");
}

async function conferirEspaco(a: Ambiente, bs: Banco[]): Promise<void> {
  let precisa = 300 * 2 ** 20;
  precisa += Number((await a.rodar("du", ["-sk", join(a.raiz, "node_modules")])).split(/\s/)[0]) * 1024 * 1.5;
  for (const b of bs) precisa += Number(await a.rodar("psql", [...b.args, "-d", b.nome, "-XAtq", "-c", "SELECT pg_database_size(current_database())"], { env: b.env }));
  for (const p of [a.raiz, a.home]) {
    const s = statfsSync(p), livre = s.bavail * s.bsize;
    if (livre < precisa) throw new Error(`falta espaço em disco: a atualização precisa de ${Math.ceil(precisa / 2 ** 20)} MB livres e há ${Math.floor(livre / 2 ** 20)} MB`);
  }
}

async function copiar(a: Ambiente, bs: Banco[], de: string, versaoDe: string, versaoPara: string): Promise<string> {
  const pasta = join(a.home, ".local", "state", "atlas", "backups", `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "")}-${versaoDe}-para-${versaoPara}`);
  mkdirSync(pasta, { recursive: true, mode: 0o700 }); chmodSync(pasta, 0o700);
  for (const b of bs) {
    const f = join(pasta, `${b.nome}.dump`);
    await a.rodar("pg_dump", [...b.args, "-Fc", "-f", f, b.nome], { env: b.env, limite: 30 * MINUTO });
    chmodSync(f, 0o600);
  }
  writeFileSync(join(pasta, "commit-anterior.txt"), `${de}\n`, { mode: 0o600 });
  const doHome = [".config/atlas", ...(existsSync(pastaDasUnits(a.home)) ? readdirSync(pastaDasUnits(a.home)).filter((u) => u.startsWith("atlas-")).map((u) => `.config/systemd/user/${u}`) : [])];
  const daRaiz = ["config.env", "atlas.config.yaml"].filter((f) => existsSync(join(a.raiz, f)));
  await a.rodar("tar", ["-czf", join(pasta, "configuracao.tgz"), "-C", a.home, ...doHome, ...(daRaiz.length ? ["-C", a.raiz, ...daRaiz] : [])]);
  chmodSync(join(pasta, "configuracao.tgz"), 0o600);
  return pasta;
}

/** The same steps as instalar.sh after the code is in place, without what needs sudo. */
async function aplicar(a: Ambiente): Promise<void> {
  const node = (...args: string[]) => a.rodar(a.node, args, { cwd: a.raiz, env: { PATH: `${dirname(a.node)}:${process.env.PATH ?? "/usr/bin:/bin"}` }, limite: 5 * MINUTO });
  await node("src/instalar.ts", "--sem-build", "--sem-banco", "--sobrescrever");
  await systemctl(a, "daemon-reload");
  await node("src/casa.ts");
  const cfg = join(a.home, ".config", "atlas"), ids = bancos(a).map((b) => b.id).filter((id) => id !== "entrada");
  const ligados: string[] = [];
  for (const id of ids) if (await systemctl(a, "is-enabled", `atlas-core@${id}.service`).then(() => true, () => false)) ligados.push(id);
  for (const id of ["entrada", ...ligados]) {
    const arq = join(cfg, `provisionar-${id}.json`);
    rmSync(arq, { force: true });
    await systemctl(a, "start", `atlas-provisionar@${id}.service`).catch((e) => {
      let motivo = e.message; try { motivo = JSON.parse(readFileSync(arq, "utf8")).erro ?? motivo; } catch { /* no state file: the error of systemctl */ }
      throw new Error(`o banco de ${id} não ficou pronto: ${motivo}`);
    });
  }
}

export async function atualizar(a: Ambiente, p: Pedido): Promise<void> {
  const fase = (f: Parameters<typeof mudarEstado>[1]) => { const e = mudarEstado(a.home, f); a.log(`${e.fase}${e.erro ? `: ${e.erro}` : ""}`); };
  let versaoDe = "?";
  try { versaoDe = JSON.parse(readFileSync(join(a.raiz, "package.json"), "utf8")).version; } catch { /* reported below */ }
  fase({ fase: "conferindo", de: versaoDe, para: p.para, quem: p.quem, inicio: new Date().toISOString(), erro: null, backup: null, missoes: undefined });
  const trabalho = pastaDeTrabalho(a.raiz);
  let commit: string, de: string, preparo: string;
  try {
    if (lerMarca(a.home)) throw new Error("uma atualização anterior parou no meio e ainda não foi desfeita; reinicie a máquina ou rode: systemctl --user start atlas-atualizar-retomar");
    if (compararVersoes(p.para, versaoDe) <= 0) throw new Error(`a versão ${p.para} não é mais nova que a instalada (${versaoDe})`);
    if ((await git(a, a.raiz, ["status", "--porcelain", "--untracked-files=no"])).trim()) throw new Error("a pasta do Atlas tem mudanças locais em arquivos do projeto; guarde-as ou desfaça-as antes de atualizar");
    de = (await git(a, a.raiz, ["rev-parse", "HEAD"])).trim();
    const bs = bancos(a);
    if (p.quando === "agora") { const n = await missoes(a, await units(a)); if (n) throw new Error(emAndamento(n)); }
    await conferirEspaco(a, bs);

    fase({ fase: "baixando" });
    rmSync(trabalho, { recursive: true, force: true });
    ({ commit, preparo } = await baixar(a, p.para));
    await conferirPasta(a, de, commit, versaoDe, p.para, preparo);

    fase({ fase: "preparando" });
    const npm = { cwd: preparo, env: { PATH: `${dirname(a.node)}:${process.env.PATH ?? "/usr/bin:/bin"}`, NPM_CONFIG_UPDATE_NOTIFIER: "false" }, limite: 20 * MINUTO };
    await a.rodar(a.npm, ["ci", "--no-audit", "--no-fund", "--loglevel=error"], npm);
    await a.rodar(a.npm, ["run", "-s", "ui:build"], npm);
    for (const f of [join("ui", "dist", "index.html"), "node_modules"]) if (!existsSync(join(preparo, f))) throw new Error(`a preparação da versão não criou ${f}`);

    // Missions, and scheduled jobs of the packages: neither is cut in the middle.
    for (let i = 0; ; i++) {
      const us = await units(a), n = await missoes(a, us), trabalhando = us.find((u) => u.nome.endsWith(".service") && u.ativa === "activating" && u.sub === "start");
      if (!n && !trabalhando) break;
      if (n && p.quando === "agora") throw new Error(emAndamento(n));
      if (i >= (p.quando === "agora" ? 20 : 24 * 240)) throw new Error(n ? `${emAndamento(n)}; esperei um dia e parei` : `o serviço agendado ${trabalhando!.nome} não terminou; tente de novo daqui a pouco`);
      fase({ fase: "esperando", missoes: n });
      await a.esperar(15_000);
    }

    fase({ fase: "copiando", missoes: undefined });
    fase({ fase: "copiando", backup: await copiar(a, bs, de, versaoDe, p.para) });
    if ((await git(a, a.raiz, ["status", "--porcelain", "--untracked-files=no"])).trim() || (await git(a, a.raiz, ["rev-parse", "HEAD"])).trim() !== de) throw new Error("a pasta do Atlas mudou durante a preparação; tente de novo");
    guardarSaida(a.home, import.meta.dirname);
    await systemctl(a, "enable", "atlas-atualizar-retomar.service").catch(() => {});
  } catch (e: any) {
    const s = statfsSync(a.raiz), cheio = s.bavail * s.bsize < 200 * 2 ** 20;
    rmSync(trabalho, { recursive: true, force: true });
    fase({ fase: "falhou", erro: cheio ? `o disco encheu durante a preparação. ${e.message}` : e.message, missoes: undefined });
    return;
  }

  try {
    fase({ fase: "trocando" });
    const us = await units(a), ligadas = us.map((u) => u.nome), saudaveis = us.filter((u) => u.ativa === "active" && u.nome.endsWith(".service")).map((u) => u.nome);
    const portas = a.portas(saudaveis);
    marcar(a.home, { raiz: a.raiz, de, para: commit, ligadas, saudaveis, portas });
    // First whatever brings new work from people; then look again, and only then the cores.
    const portaDeEntrada = ligadas.filter((u) => /^atlas-(entrada|web)/.test(u)), resto = ligadas.filter((u) => !portaDeEntrada.includes(u));
    if (portaDeEntrada.length) await systemctl(a, "stop", ...portaDeEntrada);
    const n = await missoes(a, us);
    if (n) {
      if (portaDeEntrada.length) await systemctl(a, "start", ...portaDeEntrada);
      desmarcar(a.home); rmSync(trabalho, { recursive: true, force: true });
      fase({ fase: "falhou", erro: emAndamento(n) });
      return;
    }
    if (resto.length) await systemctl(a, "stop", ...resto);
    for (const pasta of PASTAS) {
      const usada = join(a.raiz, pasta), guardada = join(trabalho, "anterior", pasta);
      mkdirSync(dirname(guardada), { recursive: true }); mkdirSync(dirname(usada), { recursive: true });
      if (existsSync(usada)) renameSync(usada, guardada);
      renameSync(join(preparo, pasta), usada);
    }
    await git(a, a.raiz, ["reset", "--hard", "--quiet", commit]);
    await aplicar(a);
    if (ligadas.length) await systemctl(a, "start", ...ligadas);
    fase({ fase: "testando" });
    await conferirNoAr(a, saudaveis, portas, true);
    desmarcar(a.home);
  } catch (e: any) {
    await desfazer(a, e.message);
    return;
  }
  rmSync(trabalho, { recursive: true, force: true });
  fase({ fase: "pronto" });
}
