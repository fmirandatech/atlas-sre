/**
 * Registro de pacotes da instalação: ~/.config/atlas/pacotes.yaml (ou ATLAS_REGISTRO), fora do git.
 * Cada pacote roda isolado, com o seu atlas-core, o seu atlas-web e o seu banco. Entre pacotes,
 * só passam contagens e o pedido de missão que uma pessoa aprovou (src/core/pedidos.ts). Sem registro, o Atlas roda como antes (um pacote pelo atlas.config.yaml).
 */
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

/** Mensageiro (issue #15): who this package may send requests to and receive them from. Edited only by the admin, here, outside any project folder. */
export interface CaminhoDoMensageiro { manda_para: string[]; recebe_de: string[] }
export interface PacoteDoRegistro { id: string; nome: string; pasta: string; banco: string; porta_core: number; porta_web: number; atras_da_entrada?: boolean; mensageiro?: CaminhoDoMensageiro }

export const CAMINHO_REGISTRO = process.env.ATLAS_REGISTRO || join(homedir(), ".config", "atlas", "pacotes.yaml");

const RE_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
/** Caminhos da entrada única: um pacote não pode ter esses ids. */
const RESERVADOS = new Set(["entrada", "login", "sair", "api", "static", "assets"]);
const RE_BANCO = /^[a-z_][a-z0-9_]{0,62}$/;

function porta(v: unknown, campo: string, id: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) throw new Error(`pacote "${id}": ${campo} inválida (${String(v)}); use um número entre 1024 e 65535`);
  return n;
}

function lerCaminho(m: any, id: string): CaminhoDoMensageiro {
  const lista = (v: unknown, campo: string) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || !v.every((x) => RE_ID.test(String(x)))) throw new Error(`pacote "${id}": mensageiro.${campo} tem de ser uma lista de ids de pacote`);
    return [...new Set(v.map(String))];
  };
  return { manda_para: lista(m?.manda_para, "manda_para"), recebe_de: lista(m?.recebe_de, "recebe_de") };
}

/** Valida o conteúdo do pacotes.yaml. Pura: lança Error citando o item problemático. */
export function validarRegistro(bruto: unknown): PacoteDoRegistro[] {
  const lista = (bruto as any)?.pacotes;
  if (lista === undefined || lista === null) return [];
  if (!Array.isArray(lista)) throw new Error("pacotes.yaml: 'pacotes' tem de ser uma lista");
  const out: PacoteDoRegistro[] = [];
  for (const x of lista) {
    const id = String(x?.id ?? "");
    if (!RE_ID.test(id)) throw new Error(`pacotes.yaml: id de pacote inválido: "${id}" (minúsculas, números e hífen)`);
    if (RESERVADOS.has(id)) throw new Error(`pacotes.yaml: o id "${id}" é reservado pela entrada do Atlas; escolha outro`);
    if (out.some((p) => p.id === id)) throw new Error(`pacotes.yaml: o id "${id}" aparece duas vezes`);
    const nome = String(x?.nome ?? "").trim() || id;
    const pastaBruta = String(x?.pasta ?? "").trim();
    if (!pastaBruta) throw new Error(`pacote "${id}": falta a pasta`);
    const pasta = pastaBruta.replace(/^~(?=\/|$)/, homedir());
    if (!pasta.startsWith("/")) throw new Error(`pacote "${id}": a pasta tem de ser um caminho absoluto (${pastaBruta})`);
    const banco = String(x?.banco ?? "");
    if (!RE_BANCO.test(banco)) throw new Error(`pacote "${id}": nome de banco inválido: "${banco}"`);
    const doBanco = out.find((p) => p.banco === banco);
    if (doBanco) throw new Error(`pacotes.yaml: o banco ${banco} está em ${doBanco.id} e em ${id}; cada pacote tem o seu`);
    out.push({ id, nome, pasta, banco, porta_core: porta(x?.porta_core, "porta_core", id), porta_web: porta(x?.porta_web, "porta_web", id), ...(x?.atras_da_entrada === true ? { atras_da_entrada: true } : {}),
      ...(x?.mensageiro ? { mensageiro: lerCaminho(x.mensageiro, id) } : {}) });
  }
  // The Mensageiro path only names packages that exist, and never the package itself.
  for (const p of out) for (const alvo of [...(p.mensageiro?.manda_para ?? []), ...(p.mensageiro?.recebe_de ?? [])]) {
    if (alvo === p.id) throw new Error(`pacote "${p.id}": o mensageiro não manda nem recebe de si mesmo`);
    if (!out.some((o) => o.id === alvo)) throw new Error(`pacote "${p.id}": o mensageiro cita o pacote "${alvo}", que não existe no registro`);
  }
  const usadas = new Map<number, string>();
  for (const p of out) for (const n of [p.porta_core, p.porta_web]) {
    const dono = usadas.get(n);
    if (dono !== undefined) throw new Error(`pacotes.yaml: a porta ${n} está em ${dono} e em ${p.id}`);
    usadas.set(n, p.id);
  }
  return out;
}

/** Lê e valida o registro. Arquivo ausente = nenhum pacote registrado. */
export function lerRegistro(caminho: string = CAMINHO_REGISTRO): PacoteDoRegistro[] {
  if (!existsSync(caminho)) return [];
  return validarRegistro(parseYaml(readFileSync(caminho, "utf8")));
}

/** The package by its id; throws if it is not registered or its folder is gone. The folder is only checked here, so that one missing folder does not stop the other packages. */
export function doRegistro(id: string, regs: PacoteDoRegistro[] = lerRegistro()): PacoteDoRegistro {
  const p = regs.find((r) => r.id === id);
  if (!p) throw new Error(`pacote "${id}" não está no registro (${CAMINHO_REGISTRO})`);
  if (!existsSync(p.pasta)) throw new Error(`pacote "${id}": a pasta ${p.pasta} não existe; devolva a pasta ou corrija o caminho em ${CAMINHO_REGISTRO}`);
  return p;
}

const CABECALHO = "# Registro de pacotes do Atlas (fora do git). Cada pacote roda isolado: atlas-core@<id>, atlas-web@<id> e o seu banco.\n";
const dentroDe = (filho: string, pai: string) => filho === pai || filho.startsWith(pai.endsWith(sep) ? pai : pai + sep);

const real = (p: string) => { try { return realpathSync(p); } catch { return resolve(p); } };
// Pastas do HOME que guardam credencial e configuração: nunca viram pacote (a missão rodaria nelas).
export const SENSIVEIS_DO_HOME = [".config", ".ssh", ".local", ".cache", ".gnupg", ".aws", ".kube", ".azure", ".docker", ".claude"];

/** Motivo para recusar a pasta de um pacote novo, ou null. Compara pelo caminho real (symlink resolvido). */
export function validarPastaDoPacote(pasta: string, regs: PacoteDoRegistro[], ctx: { home: string; raizAtlas: string }): string | null {
  if (!pasta.startsWith("/")) return `a pasta tem de ser um caminho absoluto (${pasta})`;
  if (!existsSync(pasta) || !statSync(pasta).isDirectory()) return `a pasta ${resolve(pasta)} não existe ou não é um diretório`;
  const p = real(pasta);
  const home = real(ctx.home);
  if (p === "/" || dentroDe(home, p)) return "a pasta de um pacote não pode ser a raiz, o HOME inteiro nem uma pasta acima dele";
  const sensivel = SENSIVEIS_DO_HOME.find((x) => dentroDe(p, join(home, x)));
  if (sensivel) return `a pasta ~/${sensivel} guarda credenciais e configuração; escolha a pasta do cliente ou do projeto`;
  const raiz = real(ctx.raizAtlas);
  if (dentroDe(p, raiz) || dentroDe(raiz, p)) return "a pasta de um pacote não pode ser a do próprio Atlas";
  for (const r of regs) {
    const q = real(r.pasta);
    if (q === p) return `esta pasta já é do pacote ${r.id}`;
    if (dentroDe(p, q)) return `esta pasta fica dentro da pasta do pacote ${r.id}`;
    if (dentroDe(q, p)) return `esta pasta contém a pasta do pacote ${r.id}`;
  }
  return null;
}

/** Portas TCP em escuta nesta máquina (Linux: /proc/net/tcp e tcp6). */
function portasEmEscuta(): Set<number> {
  const out = new Set<number>();
  for (const f of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    try {
      for (const l of readFileSync(f, "utf8").split("\n").slice(1)) {
        const c = l.trim().split(/\s+/);
        if (c[3] === "0A") out.add(parseInt(c[1].split(":").pop()!, 16));
      }
    } catch { /* sem /proc: só o registro conta */ }
  }
  return out;
}

/** O pacote novo: id pela pasta, banco atlas_<id>, primeiro par de portas livre a partir de 8808/8809. Lança com o motivo. */
export function novoPacote(regs: PacoteDoRegistro[], d: { id?: string; nome: string; pasta: string }, portaLivre?: (n: number) => boolean): PacoteDoRegistro {
  const pasta = real(d.pasta);
  const id = d.id ?? basename(pasta).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 41);
  if (!RE_ID.test(id)) throw new Error(`id de pacote inválido: "${id}" (minúsculas, números e hífen)`);
  if (RESERVADOS.has(id)) throw new Error(`o id "${id}" é reservado pela entrada do Atlas; escolha outro`);
  if (regs.some((r) => r.id === id)) throw new Error(`o id "${id}" já está no registro`);
  for (const r of regs) {
    const q = real(r.pasta);
    if (q === pasta) throw new Error(`esta pasta já é do pacote ${r.id}`);
    if (dentroDe(pasta, q)) throw new Error(`esta pasta fica dentro da pasta do pacote ${r.id}`);
    if (dentroDe(q, pasta)) throw new Error(`esta pasta contém a pasta do pacote ${r.id}`);
  }
  const ocupadas = portaLivre ? null : portasEmEscuta();
  const livre = portaLivre ?? ((n: number) => !ocupadas!.has(n));
  const doRegistro = new Set(regs.flatMap((r) => [r.porta_web, r.porta_core]));
  for (let web = 8808; web < 65000; web += 10) {
    const core = web + 1;
    if (doRegistro.has(web) || doRegistro.has(core) || !livre(web) || !livre(core)) continue;
    return { id, nome: d.nome.trim() || id, pasta, banco: `atlas_${id.replace(/-/g, "_")}`, porta_core: core, porta_web: web };
  }
  throw new Error("nenhum par de portas livre");
}

/** Grava o registro (validado) de forma atômica: temporário e rename. */
export function gravarRegistro(regs: PacoteDoRegistro[], caminho: string = CAMINHO_REGISTRO): void {
  validarRegistro({ pacotes: regs });
  const tmp = `${caminho}.${process.pid}.tmp`;
  writeFileSync(tmp, CABECALHO + stringifyYaml({ pacotes: regs }), { mode: 0o600 });
  renameSync(tmp, caminho);
}
