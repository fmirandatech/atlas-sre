import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { semVariaveisDoEnv } from "../src/core/motores/ambiente.ts";

test("variável que vem de um .env da pasta sai do ambiente da missão; .env.example não conta", () => {
  const p = mkdtempSync(join(tmpdir(), "envp-"));
  writeFileSync(join(p, ".env"), "# comentário\nDATABASE_URL=postgres://x\nexport STRIPE_KEY=sk_x\n  SENHA = 1\n");
  writeFileSync(join(p, ".env.local"), "OUTRA=1\n");
  writeFileSync(join(p, ".env.example"), "NODE_ENV=\nPORT=\n");
  mkdirSync(join(p, "apps")); writeFileSync(join(p, "apps", ".env"), "API_TOKEN=1\n");
  const env = { PATH: "/bin", DATABASE_URL: "postgres://x", STRIPE_KEY: "sk_x", SENHA: "1", OUTRA: "1", NODE_ENV: "development", PORT: "3000", GLAB_CONFIG_DIR: "/p/.glab", API_TOKEN: "1" };
  assert.deepEqual(semVariaveisDoEnv(env, p), { PATH: "/bin", NODE_ENV: "development", PORT: "3000", GLAB_CONFIG_DIR: "/p/.glab", API_TOKEN: "1" });
});
