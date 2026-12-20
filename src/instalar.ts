#!/usr/bin/env node
/**
 * Instalador do Atlas (nativo, systemd --user). Idempotente: pode rodar de novo.
 *
 *   node src/instalar.ts --ver                 # mostra o que faria, não escreve nada
 *   node src/instalar.ts                       # instala (sem ligar nada)
 *   node src/instalar.ts --ativar              # instala e liga atlas-core e atlas-web
 *
 * Opções:
 *   --destino DIR      onde gravar as units (padrão ~/.config/systemd/user)
 *   --ambiente ARQ     EnvironmentFile extra das units (padrão -%h/.config/atlas/ambiente.env, opcional)
 *   --path P           PATH das units (padrão: pasta deste node + ~/.local/bin + sistema)
 *   --sem-build        não roda npm ci nem o build da ponte
 *   --sem-banco        não aplica o schema
 *   --sobrescrever     troca units que já existem com conteúdo diferente (a anterior fica em <unit>.antes)
 *
 * Passos:
 *   1. arquivos de configuração que faltam (atlas.config.yaml, config.env, secrets.env), a partir de deploy/;
 *   2. dependências e build da ponte;
 *   3. schema no banco (núcleo + pacotes);
 *   4. units: templates de deploy/ e da pasta deploy/ de cada pacote carregado, e
 *      units geradas para estações que declaram script e agenda;
 *   5. com --ativar: daemon-reload e liga só atlas-core e atlas-web. Estações (timers)
 *      ficam para você ligar uma a uma, pela interface do Atlas ou com systemctl --user enable --now.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { renderizar, unitsDaEstacao } from "./instalar-units.ts";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOME = homedir();
const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opcao = (f: string) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const VER = flag("--ver");
const log = (...a: unknown[]) => console.log(VER ? "[ver]" : "     ", ...a);

// ---- 0. node ---------------------------------------------------------------
const [maior, menor] = process.versions.node.split(".").map(Number);
if (maior < 22 || (maior === 22 && menor < 18)) {
  console.error(`Node ${process.versions.node}: o Atlas precisa do Node 22.18+ (roda TypeScript direto).`);
  process.exit(1);
}

// ---- 1. configuração ---------------------------------------------------------
function semSobrescrever(origem: string, destino: string, segredo = false) {
  if (existsSync(destino)) { log(`mantido ${destino}`); return; }
  log(`criado ${destino} (a partir de ${origem.replace(RAIZ + "/", "")})${segredo ? ", permissão 600" : ""}`);
  if (VER) return;
  mkdirSync(dirname(destino), { recursive: true });
  copyFileSync(origem, destino);
  if (segredo) chmodSync(destino, 0o600);
}
semSobrescrever(join(RAIZ, "deploy", "atlas.config.exemplo.yaml"), join(RAIZ, "atlas.config.yaml"));
semSobrescrever(join(RAIZ, "deploy", "config.env.exemplo"), join(RAIZ, "config.env"));
semSobrescrever(join(RAIZ, "deploy", "secrets.env.example"), join(HOME, ".config", "atlas", "secrets.env"), true);

// ---- 2. dependências e build ---------------------------------------------------
if (!flag("--sem-build")) {
  const npm = (a: string[]) => { log(`npm ${a.join(" ")}`); if (!VER) execFileSync("npm", a, { cwd: RAIZ, stdio: "inherit" }); };
  if (!existsSync(join(RAIZ, "node_modules"))) npm(["ci"]);
  npm(["run", "ui:build"]);
}

// A partir daqui o núcleo pode ser importado: atlas.config.yaml já existe.
const { pacotes, doPacote } = await import("./core/pacote.ts");
log(`pacotes: ${pacotes.length ? pacotes.map((p) => p.id).join(", ") : "nenhum (modo demonstração)"}`);

// ---- 3. banco -------------------------------------------------------------------
if (!flag("--sem-banco")) {
  if (VER) log("aplicaria o schema do núcleo e dos pacotes");
  else {
    const { migrate } = await import("./db/migrate.ts");
    const { pool } = await import("./db/client.ts");
    try { await migrate(); log("schema aplicado"); }
    catch (e: any) { console.error(`      banco indisponível (${e.message}). Confira config.env e a senha; rode de novo ou use --sem-banco.`); }
    finally { await pool.end(); }
  }
}

// ---- 4. units -------------------------------------------------------------------
const NODE = process.execPath;
const PATH = opcao("--path") ?? [dirname(NODE), "%h/.local/bin", "/usr/local/sbin", "/usr/local/bin", "/usr/bin", "/bin"].join(":");
const AMBIENTE = opcao("--ambiente");
// Instância de pacote: cada pacote tem o SEU arquivo de ambiente (~/.config/atlas/ambiente-<id>.env),
// nunca um arquivo comum a todos (isolamento). --ambiente só vale sem registro.
const ID_INSTANCIA = process.env.ATLAS_PACOTE || null;
const linhaAmbiente = ID_INSTANCIA ? `EnvironmentFile=-%h/.config/atlas/ambiente-${ID_INSTANCIA}.env`
  : AMBIENTE ? `EnvironmentFile=${AMBIENTE}` : "EnvironmentFile=-%h/.config/atlas/ambiente.env";
if (ID_INSTANCIA && AMBIENTE) log(`--ambiente ignorado na instância: o pacote ${ID_INSTANCIA} usa ~/.config/atlas/ambiente-${ID_INSTANCIA}.env`);

const vars = { raiz: RAIZ, node: NODE, path: PATH, ambiente: linhaAmbiente };

const units: Record<string, string> = {};
const daPasta = (dir: string) => {
  if (!existsSync(dir)) return;
  for (const a of readdirSync(dir).filter((x) => /^atlas-[a-z0-9-]+@?\.(service|timer|path)$/.test(x))) units[a] = readFileSync(join(dir, a), "utf8");
};
daPasta(join(RAIZ, "deploy"));
const { caminhoDoPacote } = await import("./core/pacote.ts");
const { atlasConfig } = await import("./core/configuracao.ts");
for (const r of atlasConfig.pacotes) daPasta(join(caminhoDoPacote(r), "deploy"));
// Estações do núcleo que o pacote declara (briefing:, frentes: no .atlas/pacote.yaml): o template vence o do pacote.
{
  const { pastaDaMissao } = await import("./core/motores/ambiente.ts");
  const { lerMapaBriefing, lerMapaFrentes } = await import("./core/briefing/mapa.ts");
  const pastaInst = pastaDaMissao();
  const dir = join(RAIZ, "deploy", "briefing");
  const pega = (prefixos: string[]) => { for (const a of readdirSync(dir)) if (prefixos.some((x) => a.startsWith(x))) units[a] = readFileSync(join(dir, a), "utf8"); };
  try { if (lerMapaBriefing(pastaInst)) pega(["atlas-briefing", "atlas-trigger"]); } catch (e: any) { log(`briefing: ${e.message}`); }
  try { if (lerMapaFrentes(pastaInst)) pega(["atlas-frentes"]); } catch (e: any) { log(`frentes: ${e.message}`); }
}
for (const e of doPacote.estacoes) for (const [n, t] of Object.entries(unitsDaEstacao(e))) units[n] ??= t;

// Instância de pacote (ATLAS_PACOTE): core e web viram units template (@<id>), e todo serviço do
// pacote roda marcado com o pacote, para usar o banco e as portas dele (isolamento).
const { INSTANCIA } = await import("./config.ts");
if (INSTANCIA) {
  delete units["atlas-core.service"]; delete units["atlas-web.service"];
  // O executor é do núcleo mas age no banco do pacote: uma instância por pacote, como o core e a web.
  for (const ext of ["service", "timer"]) {
    const t = units[`atlas-executor.${ext}`];
    if (!t) continue;
    delete units[`atlas-executor.${ext}`];
    units[`atlas-executor@.${ext}`] = ext === "service"
      ? t.replace(/^\[Service\]\n/m, "[Service]\nEnvironment=ATLAS_PACOTE=%i\n")
      : /^Unit=/m.test(t) ? t.replace(/^Unit=.*$/m, "Unit=atlas-executor@%i.service") : t.replace(/^\[Timer\]\n/m, "[Timer]\nUnit=atlas-executor@%i.service\n");
  }
  for (const n of Object.keys(units)) {
    if (n.includes("@") || !n.endsWith(".service") || n === "atlas-entrada.service") continue;
    units[n] = units[n].replace(/^\[Service\]\n/m, `[Service]\nEnvironment=ATLAS_PACOTE=${INSTANCIA.id}\n`);
  }
} else {
  delete units["atlas-core@.service"]; delete units["atlas-web@.service"];
}

// Configuração comum da entrada única: criada com o padrão local quando não existe (nunca sobrescrita).
{
  const { entradaEnvPadrao } = await import("./instalar-units.ts");
  const arq = join(process.env.ATLAS_SEGREDOS_DIR || join(HOME, ".config", "atlas"), "entrada.env");
  if (!existsSync(arq)) { log(`nova: ${arq}`); if (!VER) { mkdirSync(dirname(arq), { recursive: true, mode: 0o700 }); writeFileSync(arq, entradaEnvPadrao(), { mode: 0o600 }); } }
}

const DESTINO = opcao("--destino") ?? join(HOME, ".config", "systemd", "user");
let novas = 0, iguais = 0, diferentes = 0;
for (const [nome, t] of Object.entries(units).sort()) {
  const conteudo = renderizar(t, nome.includes("@") ? { ...vars, ambiente: "EnvironmentFile=-%h/.config/atlas/ambiente-%i.env" } : nome === "atlas-entrada.service" ? { ...vars, ambiente: "" } : vars);
  const alvo = join(DESTINO, nome);
  const atual = existsSync(alvo) ? readFileSync(alvo, "utf8") : null;
  if (atual === conteudo) { iguais++; continue; }
  if (atual !== null && !flag("--sobrescrever")) { diferentes++; log(`DIFERENTE, mantida: ${alvo} (use --sobrescrever)`); continue; }
  novas++;
  log(`${atual === null ? "nova" : "trocada"}: ${alvo}`);
  if (!VER) {
    mkdirSync(DESTINO, { recursive: true });
    if (atual !== null) writeFileSync(`${alvo}.antes`, atual);
    writeFileSync(alvo, conteudo);
  }
}
log(`units: ${novas} gravada(s), ${iguais} já iguais, ${diferentes} diferente(s) mantida(s)`);

// ---- 5. ativar ------------------------------------------------------------------
if (flag("--ativar")) {
  const sc = (a: string[]) => { log(`systemctl --user ${a.join(" ")}`); if (!VER) execFileSync("systemctl", ["--user", ...a], { stdio: "inherit" }); };
  sc(["daemon-reload"]);
  const { INSTANCIA: inst } = await import("./config.ts");
  sc(["enable", "--now", ...(inst ? [`atlas-core@${inst.id}.service`, `atlas-web@${inst.id}.service`] : ["atlas-core.service", "atlas-web.service"])]);
}

const { config: cfgFinal } = await import("./config.ts");
const endereco = INSTANCIA?.atras_da_entrada ? `http://localhost:8780/${INSTANCIA.id}/ (pela entrada única, com login)` : `http://127.0.0.1:${cfgFinal.dashboard.port}`;
console.log(`
Pronto. Próximos passos:
  - modelo: o Atlas usa o login do Claude Code desta máquina (rode \`claude\` uma vez e entre); se preferir uma chave da API, ponha ANTHROPIC_API_KEY em ~/.config/atlas/secrets.env;
  - banco: confira a senha (ATLAS_DB_PASSWORD) em ~/.config/atlas/secrets.env e o endereço em config.env;
  - ${flag("--ativar") ? "abra" : "ligue com `node src/instalar.ts --ativar` e abra"} ${endereco};
  - serviços agendados: ligue pela interface do Atlas ou com systemctl --user enable --now <timer>.
O caminho recomendado para uma instalação nova é o ./instalar.sh, que faz tudo isto e liga a entrada única em http://localhost:8780.`);
