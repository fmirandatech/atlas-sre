import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const RAIZ = join(import.meta.dirname, "..");
const NOME = ["fel", "ipe"].join("");

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (n === "node_modules" || n === "dist") return [];
    return statSync(p).isDirectory() ? arquivos(p) : [p];
  });
}

test("nenhum nome fixo de pessoa no código, nos testes e no deploy", () => {
  const achados = ["src", "ui/src", "deploy", "test"].flatMap((d) => arquivos(join(RAIZ, d)))
    .filter((p) => /\.(ts|tsx|sql|service|timer|yaml|yml|md|html|js|css|env|exemplo)$/.test(p) || /exemplo/.test(p))
    .filter((p) => new RegExp(NOME, "i").test(readFileSync(p, "utf8")))
    .map((p) => p.slice(RAIZ.length + 1));
  assert.deepEqual(achados, []);
});

// Migração: só num banco temporário (ATLAS_TESTE_OPERADOR_DB=1).
const pular = !process.env.ATLAS_TESTE_OPERADOR_DB;
test("migração: o histórico com o nome vira operador; aplicar de novo não muda nada", { skip: pular }, async () => {
  const { q, pool } = await import("../src/db/client.ts");
  after(async () => { await pool.end(); });
  const sql = readFileSync(join(RAIZ, "src/db/atlas.sql"), "utf8");
  // estado antigo: CHECK com o nome e linhas gravadas com ele
  await q(`ALTER TABLE atlas.mensagens DROP CONSTRAINT IF EXISTS mensagens_papel_check`);
  await q(`ALTER TABLE atlas.mensagens ADD CONSTRAINT mensagens_papel_check CHECK (papel IN ('${NOME}','atlas','ferramenta','erro'))`);
  const [conv] = await q(`INSERT INTO atlas.conversas (titulo) VALUES ('t') RETURNING id`);
  await q(`INSERT INTO atlas.mensagens (conversa_id, papel, texto) VALUES ($1,$2,'oi')`, [conv.id, NOME]);
  const [m] = await q(`INSERT INTO atlas.missoes (titulo, pedido, agente, motor, origem) VALUES ('t','p','a','claude',$1) RETURNING id`, [NOME]);
  await q(`INSERT INTO atlas.eventos (missao_id, tipo, agente, dados) VALUES ($1,'aprovacao',$2,$3)`, [m.id, NOME, { estado: `aprovada-pelo-${NOME}` }]);
  await q(`INSERT INTO atlas.eventos (missao_id, tipo, agente, dados) VALUES ($1,'intervencao',$2,'{"texto":"x"}')`, [m.id, NOME]);
  await q(sql);
  assert.equal((await q(`SELECT papel FROM atlas.mensagens WHERE conversa_id=$1`, [conv.id]))[0].papel, "operador");
  assert.equal((await q(`SELECT origem FROM atlas.missoes WHERE id=$1`, [m.id]))[0].origem, "operador");
  const evs = await q(`SELECT agente, dados FROM atlas.eventos WHERE missao_id=$1 ORDER BY id`, [m.id]);
  assert.deepEqual(evs.map((e: any) => e.agente), ["operador", "operador"]);
  assert.equal(evs[0].dados.estado, "aprovada");
  await assert.rejects(q(`INSERT INTO atlas.mensagens (conversa_id, papel, texto) VALUES ($1,$2,'x')`, [conv.id, NOME]));
  const [{ origem }] = await q(`SELECT column_default AS origem FROM information_schema.columns WHERE table_schema='atlas' AND table_name='missoes' AND column_name='origem'`);
  assert.match(origem, /operador/);
  await q(sql); // de novo: nada muda e nada quebra
  assert.equal((await q(`SELECT count(*)::int AS n FROM atlas.eventos WHERE agente=$1`, [NOME]))[0].n, 0);
});
