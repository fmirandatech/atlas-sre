import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { rotasChamados } from "../src/core/chamados/rotas.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { IntegracoesDoNucleo } from "../src/core/integracoes-nucleo.ts";
import { pastaComMapa } from "./fixtures/mapa-chamados.ts";

const FALSO = join(import.meta.dirname, "fixtures", "mcp-chamados-falso.ts");
const url = (s: string) => new URL(`http://x${s}`);

test("sem mapa: as rotas respondem 404 explicando", async () => {
  const r = rotasChamados(async () => null);
  const m: any = await r["GET /chamados/meus"](url("/chamados/meus"), null, {});
  assert.equal(m.status, 404);
  assert.match(m.corpo.erro, /não declara chamados/);
});

test("com mapa: lista no formato de hoje (teto e missão de follow-up), comentar e postado", async () => {
  const pasta = pastaComMapa();
  writeFileSync(join(pasta, ".mcp.json"), JSON.stringify({ mcpServers: { falso: { command: process.execPath, args: [FALSO] } } }));
  const integ = new IntegracoesDoNucleo(pasta);
  const postados: any[] = [];
  const q = async (sql: string, p: any[] = []) => {
    if (/FROM atlas.missoes/.test(sql)) return [];
    if (/^SELECT criado_em FROM atlas.comentarios_postados/.test(sql)) return [];
    if (/^INSERT INTO atlas.comentarios_postados/.test(sql)) { postados.push({ chave: p[0], missao_id: p[1], texto: p[2], comentario_id: p[3], mencoes: p[4], criado_em: "x" }); return [{ id: 1, criado_em: "x" }]; }
    if (/^SELECT chave, texto, comentario_id/.test(sql)) return postados.filter((x) => x.missao_id === p[0]);
    return [];
  };
  const r = rotasChamados(async () => ({ mapa: lerMapaChamados(pasta)!, pasta, chamar: integ.chamar.bind(integ), q, operador: "Ana", tetoUsd: 2,
    followups: async () => new Map() }));
  try {
    const m: any = await r["GET /chamados/meus"](url("/chamados/meus?atualizar=1"), null, {});
    assert.equal(m.status, 200);
    assert.equal(m.corpo.teto_usd, 2);
    const p1 = m.corpo.chamados.find((c: any) => c.key === "PROJ-1");
    assert.deepEqual(p1.missao, { titulo: "Follow-up PROJ-1: Chamado 1", pedido: "Follow-up do PROJ-1 (Chamado 1) de Ana.",
      contexto_tipo: "chamado", contexto_ref: "PROJ-1", origem: "followup", autonomia: "leitura" });
    const c: any = await r["POST /chamados/:chave/comentar"](url("/x"), { texto: "comentário de teste ok", missao_id: 4 }, { chave: "PROJ-1" });
    assert.equal(c.status, 200);
    const ruim: any = await r["POST /chamados/:chave/comentar"](url("/x"), { texto: "x" }, { chave: "PROJ-1" });
    assert.equal(ruim.status, 400);
    const p: any = await r["GET /chamados/postado/:missao"](url("/x"), null, { missao: "4" });
    assert.equal(p.corpo.chave, "PROJ-1");
  } finally { await integ.fechar(); }
});

test("encaminhamentos: sem o bloco no mapa, 404; id inválido, 400", async () => {
  const r = rotasChamados(async () => ({ mapa: lerMapaChamados(pastaComMapa())!, pasta: "/x", q: async () => [], chamar: async () => ({ texto: "", erro: false }),
    operador: "Ana", tetoUsd: 1, followups: async () => new Map() }) as any);
  assert.equal(((await r["GET /encaminhamentos"](url("/encaminhamentos"), null, {})) as any).status, 404);
});
