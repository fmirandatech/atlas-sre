/**
 * Pastas com projeto na máquina (plano 7): onde o operador provavelmente trabalha, para oferecer um pacote
 * para cada uma. Procura em ~, ~/Projects, ~/Work, ~/code, ~/src, ~/dev e ~/projetos, até dois níveis,
 * sem pastas ocultas nem node_modules. Só lê nomes e alguns arquivos pequenos; nada de credencial.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";

export interface PastaComProjeto { pasta: string; nome: string; sinais: string[] }

const RAIZES = ["", "Projects", "Work", "code", "src", "dev", "projetos", "Projetos"];
const PULAR = new Set(["node_modules", "Library", "snap", "go", "Downloads", "Documents", "Desktop", "Music", "Pictures", "Videos", "Public", "Templates"]);

function sinaisDe(p: string): string[] {
  const s: string[] = [];
  const tem = (a: string) => existsSync(join(p, a));
  // A .claude só com settings.local.json nasce em qualquer pasta onde se rodou o Claude Code: não faz projeto.
  let claudeUtil = false;
  try { claudeUtil = readdirSync(join(p, ".claude")).some((a) => a !== "settings.local.json"); } catch { /* sem .claude */ }
  if (tem("CLAUDE.md")) s.push("Claude Code (CLAUDE.md)");
  else if (claudeUtil) s.push("Claude Code (pasta .claude)");
  if (tem("AGENTS.md")) s.push("Codex (AGENTS.md)");
  if (tem(".git")) {
    let host = "";
    try { const m = /url\s*=\s*(?:\S+@)?(?:[a-z+]+:\/\/)?(?:[^@/\s]+@)?([^:/\s]+)/.exec(readFileSync(join(p, ".git", "config"), "utf8")); host = m?.[1] ?? ""; } catch { /* sem remoto */ }
    s.push(host ? `git: ${host}` : "git");
  }
  if (tem("package.json")) s.push("Node");
  if (tem("pyproject.toml") || tem("requirements.txt")) s.push("Python");
  if (tem("go.mod")) s.push("Go");
  if (tem("Cargo.toml")) s.push("Rust");
  try { if (readdirSync(p).some((a) => a.endsWith(".tf"))) s.push("Terraform"); } catch { /* sem leitura */ }
  if (tem(".gitlab-ci.yml") || tem(".github")) s.push("CI");
  return s;
}

const ehProjeto = (s: string[]) => s.some((x) => x.startsWith("Claude") || x.startsWith("Codex") || x.startsWith("git") || x === "Node" || x === "Python" || x === "Go" || x === "Rust" || x === "Terraform");

/** Até `limite` pastas com projeto, fora as que já são pacote (ou estão dentro de um). */
export function pastasComProjeto(home: string, pacotes: string[], limite = 30, excluir: string[] = []): PastaComProjeto[] {
  const reais = [...pacotes, ...excluir].map((p) => { try { return realpathSync(p); } catch { return p; } });
  const jaE = (p: string) => reais.some((q) => p === q || p.startsWith(q + "/"));
  const out: PastaComProjeto[] = [], vistas = new Set<string>();
  const olhar = (dir: string, nivel: number) => {
    if (out.length >= limite) return;
    let nomes: string[] = [];
    try { nomes = readdirSync(dir); } catch { return; }
    for (const n of nomes.sort()) {
      if (out.length >= limite) return;
      if (n.startsWith(".") || PULAR.has(n)) continue;
      const p = join(dir, n);
      let real: string;
      try { if (!statSync(p).isDirectory()) continue; real = realpathSync(p); } catch { continue; }
      if (vistas.has(real) || jaE(real)) continue;
      vistas.add(real);
      const s = sinaisDe(real);
      if (ehProjeto(s)) { out.push({ pasta: real, nome: basename(real), sinais: s }); continue; }
      if (nivel < 2) olhar(p, nivel + 1);
    }
  };
  for (const r of RAIZES) { const d = join(home, r); if (existsSync(d)) olhar(d, r ? 1 : 2); }
  return out;
}
