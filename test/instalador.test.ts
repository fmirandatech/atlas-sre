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
