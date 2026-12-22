#!/usr/bin/env node
/**
 * Runs every test that needs a real Postgres, each file in its own fresh database, in parallel.
 * These tests skip themselves without their ATLAS_TESTE_* variable, so this runner sets it, and
 * fails if any of them is still skipped: a green run means they really ran.
 *
 *   ATLAS_DB_HOST=127.0.0.1 ATLAS_DB_PORT=5432 ATLAS_TESTE_PG_ADMIN=user:password node .github/scripts/db-tests.ts
 *
 * Point it only at a temporary Postgres: the tests create and drop roles and databases there.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const ROOT = join(import.meta.dirname, "..", "..");
const { ATLAS_DB_HOST: host, ATLAS_DB_PORT: port, ATLAS_TESTE_PG_ADMIN: admin } = process.env;
if (!host || !port || !admin?.includes(":")) {
  console.error("set ATLAS_DB_HOST, ATLAS_DB_PORT and ATLAS_TESTE_PG_ADMIN=user:password (a temporary Postgres)");
  process.exit(2);
}
const user = admin.slice(0, admin.indexOf(":")), password = admin.slice(admin.indexOf(":") + 1);
const connect = async (database: string) => {
  const c = new pg.Client({ host, port: Number(port), user, password, database });
  await c.connect();
  return c;
};

const files = readdirSync(join(ROOT, "test")).filter((f) => f.endsWith(".test.ts"))
  .map((f) => ({ f, flags: [...new Set(readFileSync(join(ROOT, "test", f), "utf8").match(/ATLAS_TESTE_[A-Z_]+/g) ?? [])] }))
  .filter((x) => x.flags.length);
if (!files.length) { console.error("no database test found"); process.exit(1); }

const home = mkdtempSync(join(tmpdir(), "atlas-db-tests-"));   // no local credential or configuration is read
const run = (args: string[], env: Record<string, string>) => new Promise<{ code: number; out: string }>((done) => {
  const p = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, timeout: 120_000 });
  let out = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  p.on("close", (code) => done({ code: code ?? 1, out }));
});

const server = await connect("postgres");
const names = files.map((_, i) => `atlas_dbtest_${process.pid}_${i}`);
for (const n of names) await server.query(`CREATE DATABASE ${n}`);

const results = await Promise.all(files.map(async ({ f, flags }, i) => {
  const env: Record<string, string> = {
    HOME: home, ATLAS_PACOTES: "", ATLAS_DB_NAME: names[i], ATLAS_DB_USER: user, ATLAS_DB_PASSWORD: password,
    ...Object.fromEntries(flags.filter((v) => v !== "ATLAS_TESTE_PG_ADMIN").map((v) => [v, "1"])),
  };
  const schema = await run(["src/db/migrate.ts"], env);
  if (schema.code) return { f, ok: false, why: "schema", out: schema.out };
  const c = await connect(names[i]);
  try { await c.query(readFileSync(join(ROOT, "src", "db", "entrada.sql"), "utf8")); } finally { await c.end(); }
  const r = await run(["--test", "--test-force-exit", "--test-reporter=tap", `test/${f}`], env);
  const count = (k: string) => Number(new RegExp(`^# ${k} (\\d+)`, "m").exec(r.out)?.[1] ?? NaN);
  const pass = count("pass"), skipped = count("skipped");
  const why = r.code ? "failed" : skipped !== 0 ? "skipped tests" : !(pass > 0) ? "nothing ran" : "";
  return { f, ok: !why, why, out: r.out, pass };
}));

for (const n of names) await server.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`);
await server.end();
rmSync(home, { recursive: true, force: true });

for (const r of results) {
  console.log(`${r.ok ? "ok  " : "FAIL"} ${r.f}${r.ok ? ` (${r.pass} passed)` : `: ${r.why}`}`);
  if (!r.ok) console.log(r.out);
}
process.exit(results.every((r) => r.ok) ? 0 : 1);
