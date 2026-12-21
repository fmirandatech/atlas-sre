/** O que a pessoa vê ao instalar e ao criar o primeiro administrador. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const ler = (arq: string) => readFileSync(join(RAIZ, arq), "utf8");

test("instalar.sh: não chama o agente da casa por um nome de tema (ele muda com o tema da instalação)", () => {
  const passos = [...ler("instalar.sh").matchAll(/^passo "([^"]*)"/gm)].map((m) => m[1]);
  assert.ok(passos.length >= 8);
  for (const p of passos) assert.doesNotMatch(p, /Imediato|Copiloto/, p);
});

test("instalar.sh: fora do Linux aponta o roteiro, sem prometer um caminho", () => {
  const linha = ler("instalar.sh").split("\n").find((l) => l.includes("uname -s"))!;
  assert.doesNotMatch(linha, /Docker|Compose/i);
  assert.match(linha, /ainda não são atendidos.*README\.pt-BR\.md#roteiro/);
  assert.match(ler("README.pt-BR.md"), /^## Roteiro$/m);
});

test("instalar.sh: o aviso de versão nova do npm é desligado antes da primeira chamada ao npm", () => {
  const sh = ler("instalar.sh");
  const desliga = sh.indexOf("export NPM_CONFIG_UPDATE_NOTIFIER=false"), usa = sh.indexOf('"$NPM" ');
  assert.ok(desliga > 0 && desliga < usa);
});

test("criar-admin.sh: funciona de qualquer pasta, com o Node do mise, mesmo sem node no PATH", () => {
  const casa = mkdtempSync(join(tmpdir(), "atlas-admin-"));
  const programa = (arq: string, texto: string) => { mkdirSync(dirname(arq), { recursive: true }); writeFileSync(arq, `#!/bin/sh\n${texto}\n`); chmodSync(arq, 0o755); };
  programa(join(casa, ".local/bin/mise"), '[ "$1 $2" = "where node@24" ] && echo "$HOME/node24"');
  programa(join(casa, "node24/bin/node"), 'echo "pasta=$(pwd) args=$*"');
  const saida = execFileSync(join(RAIZ, "criar-admin.sh"), { cwd: "/", env: { HOME: casa, PATH: "/usr/bin:/bin" }, encoding: "utf8" }).trim();
  assert.equal(saida, `pasta=${RAIZ.replace(/\/$/, "")} args=src/entrada/admin.ts`);
});

test("quem precisa criar o administrador pelo terminal recebe o comando que funciona", () => {
  for (const arq of ["src/entrada/paginas/login.html", "src/entrada/server.ts", "src/entrada/main.ts", "docs/INSTALAR.md"]) {
    const t = ler(arq);
    assert.doesNotMatch(t, /node src\/entrada\/admin\.ts/, arq);
    assert.match(t, /\.\/criar-admin\.sh/, arq);
  }
});

// Atualizar é rodar o instalador de novo: o que já estava no ar precisa passar a usar o código novo.
test("atualização: units trocadas, todos os pacotes ligados provisionados e reiniciados, falha com mensagem", () => {
  const sh = ler("instalar.sh");
  assert.match(sh, /src\/instalar\.ts --sem-build --sem-banco --sobrescrever/);
  assert.match(ler("src/provisionar.ts"), /"--sem-banco", "--sobrescrever", "--ativar"/);
  // Um "systemctl start" que falha não pode encerrar o script calado (set -e): quem explica é o falha.
  for (const l of sh.split("\n").filter((x) => /systemctl --user start atlas-provisionar/.test(x))) assert.match(l, /\|\| true/, l);
  assert.match(sh, /for ID in \$\(pacotes_ligados\)/);
  assert.match(sh, /systemctl --user restart "atlas-core@\$1" "atlas-web@\$1"/);
});

test("atualização: com missão em andamento, o instalador para antes de trocar o código e os serviços", () => {
  const sh = ler("instalar.sh");
  const confere = sh.indexOf("missoes_em_andamento \"$ID\""), troca = sh.indexOf('"$NPM" ci');
  assert.ok(confere > 0 && confere < troca);
});

test("pacotes_ligados: só os que têm credencial e serviço ligado; nunca o administrador nem a entrada", () => {
  const sh = ler("instalar.sh"), casa = mkdtempSync(join(tmpdir(), "atlas-lig-"));
  const funcao = sh.slice(sh.indexOf("pacotes_ligados() {"), sh.indexOf("\n}\n", sh.indexOf("pacotes_ligados() {")) + 3);
  for (const id of ["admin", "entrada", "atlas", "loja", "desligado"]) writeFileSync(join(casa, `secrets-${id}.env`), "");
  writeFileSync(join(casa, "secrets.env"), "");
  const falso = 'systemctl() { case "$4" in *desligado*) return 1;; *) return 0;; esac; }';
  const saida = execFileSync("sh", ["-euc", `CFG=${casa}\n${falso}\n${funcao}\npacotes_ligados`], { encoding: "utf8" });
  assert.deepEqual(saida.trim().split(/\s+/), ["atlas", "loja"]);
});

// "curl | sh" esconde a falha do curl: o sh recebe nada, sai com sucesso, e o erro aparecia depois, como se fosse do Node.
test("instalar_mise: tenta de novo quando a rede falha; se não baixar, diz que foi o download; não roda arquivo pela metade", () => {
  const sh = ler("instalar.sh"), ini = sh.indexOf("instalar_mise() {");
  assert.ok(ini > 0);
  assert.doesNotMatch(sh, /curl[^\n]*\|\s*sh\b/);
  const funcao = sh.slice(ini, sh.indexOf("\n}\n", ini) + 3);
  const rodar = (curl: string) => {
    const casa = mkdtempSync(join(tmpdir(), "atlas-mise-"));
    const script = `LOG=${casa}/log\nfalha() { echo "FALHA: $1 | $2"; exit 1; }\nok() { :; }\nsleep() { :; }\ncurl() { echo x >> ${casa}/tentativas; ${curl}; }\n${funcao}\ninstalar_mise && echo INSTALOU`;
    let saida = ""; try { saida = execFileSync("sh", ["-euc", script], { encoding: "utf8", env: { ...process.env, TMPDIR: casa } }); } catch (e: any) { saida = String(e.stdout); }
    return { saida, tentativas: readFileSync(join(casa, "tentativas"), "utf8").trim().split("\n").length };
  };
  // curl -o <arquivo>: o arquivo é o argumento depois de -o.
  const grava = (texto: string) => `while [ "$1" != -o ]; do shift; done; printf '%s\\n' '${texto}' > "$2"`;
  const semRede = rodar("return 7");
  assert.equal(semRede.tentativas, 3);
  assert.match(semRede.saida, /FALHA: não consegui baixar o mise.*\| .*internet/);
  const volta = rodar(`[ "$(wc -l < "\${TMPDIR}/tentativas")" -ge 2 ] || return 7; ${grava("exit 0")}`);
  assert.equal(volta.tentativas, 2);
  assert.match(volta.saida, /INSTALOU/);
  assert.match(rodar(grava("exit 3")).saida, /FALHA: o instalador do mise falhou/);
});

test("instalar.sh: cria o comando atlas em ~/.local/bin, sem sobrescrever outro programa com o mesmo nome", async () => {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, readFileSync, writeFileSync, statSync, mkdirSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const funcao = ler("instalar.sh").match(/^instalar_programa\(\) \{[\s\S]*?^\}$/m)?.[0];
  assert.ok(funcao, "a função instalar_programa existe");
  const rodar = (bin: string, path = "/usr/bin:/bin") => execFileSync("sh", ["-c", `PATH="${path}"\n${funcao}\ninstalar_programa /opt/node "/raiz com 'aspas' e \\$HOME" "${bin}"`], { encoding: "utf8" }).trim();
  const vazio = join(mkdtempSync(join(tmpdir(), "inst-")), "bin");
  assert.equal(rodar(vazio), `${vazio}/atlas`);
  const prog = readFileSync(join(vazio, "atlas"), "utf8");
  assert.match(prog, /exec '\/opt\/node' '\/raiz com '\\''aspas'\\'' e \$HOME\/src\/cli\/atlas\.ts' "\$@"/);
  assert.equal(statSync(join(vazio, "atlas")).mode & 0o777, 0o755);
  assert.equal(rodar(vazio), `${vazio}/atlas`);   // o nosso é atualizado
  const outro = join(mkdtempSync(join(tmpdir(), "inst-")), "bin"); mkdirSync(outro);
  writeFileSync(join(outro, "atlas"), "#!/bin/sh\necho outro programa\n");
  assert.equal(rodar(outro), `${outro}/atlas-sre`);
  assert.equal(readFileSync(join(outro, "atlas"), "utf8"), "#!/bin/sh\necho outro programa\n");
  // outro atlas em qualquer pasta do PATH (como o de banco de dados, em /usr/local/bin): o nosso não o esconde
  const noPath = mkdtempSync(join(tmpdir(), "inst-")), destino = join(mkdtempSync(join(tmpdir(), "inst-")), "bin");
  writeFileSync(join(noPath, "atlas"), "#!/bin/sh\n", { mode: 0o755 });
  assert.equal(rodar(destino, `${destino}:${noPath}:/usr/bin:/bin`), `${destino}/atlas-sre`);
  // link solto no lugar do comando: não escreve através dele
  const { symlinkSync, existsSync } = await import("node:fs");
  const comLink = join(mkdtempSync(join(tmpdir(), "inst-")), "bin"); mkdirSync(comLink);
  symlinkSync(join(comLink, "alvo-que-nao-existe"), join(comLink, "atlas"));
  assert.equal(rodar(comLink), `${comLink}/atlas-sre`);
  assert.equal(existsSync(join(comLink, "alvo-que-nao-existe")), false);
});

test("instalar.sh: não conseguir criar o comando atlas é aviso, não derruba a instalação", () => {
  const linha = ler("instalar.sh").split("\n").find((l) => l.includes("$(instalar_programa"))!;
  assert.ok(linha, "a chamada existe");
  assert.doesNotMatch(linha, /\|\| falha /);
});
