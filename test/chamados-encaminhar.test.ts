import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validarProposta, propor, executar, recusar, textoParaWiki, PropostaInvalida, lerTimes } from "../src/core/chamados/encaminhar.ts";
import { lerMapaChamados } from "../src/core/chamados/mapeamento.ts";
import { pastaComMapa } from "./fixtures/mapa-chamados.ts";
import { credencial, comApi, jiraFalso } from "./fixtures/jira-falso.ts";

const ENC = `  encaminhar: { times: .atlas/chamados/times.yaml, campo_time: customfield_10001, transicao: Transferir, entrar: "Iniciar atendimento|Continuar atendimento", rotulo: plataforma-encaminhado, host_no_titulo: "\\\\b(SRV[0-9]{3})\\\\b" }\n`;
const TIMES = "proprio: { id: t-plat, nome: PLATAFORMA }\ndestinos:\n  - { id: t-redes, nome: REDES }\n  - { id: t-seg, nome: SEGURANÇA }\n";

function pasta(base: string) {
  const p = pastaComMapa(comApi(base, credencial(), ENC));
  writeFileSync(join(p, ".atlas", "chamados", "times.yaml"), TIMES);
  return p;
}

/** Banco falso de encaminhamentos com o UPDATE atômico de status. */
function bancoFalso() {
  const linhas: any[] = [];
  const q = async (sql: string, p: any[] = []) => {
    const s = sql.replace(/\s+/g, " ").trim();
    if (s.startsWith("INSERT INTO atlas.encaminhamentos")) {
      if (linhas.some((l) => l.chave === p[0] && ["pendente", "executando", "erro"].includes(l.status))) { const e: any = new Error("dup"); e.code = "23505"; throw e; }
      const l = { id: linhas.length + 1, chave: p[0], resumo: p[1], host: p[2], time_atual: p[3], time_id: p[4], time_nome: p[5], motivo: p[6], comentario: p[7], origem: p[8], status: "pendente" };
      linhas.push(l); return [{ id: l.id }];
    }
    if (s.startsWith("UPDATE atlas.encaminhamentos SET status='executando'")) {
      const l = linhas.find((x) => x.id === p[0] && ["pendente", "erro"].includes(x.status));
      if (!l) return []; l.status = "executando"; return [{ ...l }];
    }
    if (s.startsWith("UPDATE atlas.encaminhamentos SET status='encaminhado'")) { Object.assign(linhas.find((x) => x.id === p[0]), { status: "encaminhado", resultado: p[4] }); return []; }
    if (s.startsWith("UPDATE atlas.encaminhamentos SET status='erro'")) { Object.assign(linhas.find((x) => x.id === p[0]), { status: "erro", resultado: p[1] }); return []; }
    if (s.startsWith("UPDATE atlas.encaminhamentos SET status='recusado'")) {
      const l = linhas.find((x) => x.id === p[0] && ["pendente", "erro"].includes(x.status)); if (!l) return []; l.status = "recusado"; return [{ id: l.id }];
    }
    throw new Error("sql inesperado: " + s);
  };
  return { q, linhas };
}

/** Jira falso: chamado PROJ-1 do operador, em "Não iniciado" até entrar em atendimento. */
function regrasJira(estado: { status: string; dono: string; categoria: string }) {
  return (r: { metodo: string; url: string; corpo: any }) => {
    if (r.url.startsWith("/rest/api/3/myself")) return { status: 200, corpo: { accountId: "id-ana" } };
    if (r.url.startsWith("/rest/api/2/issue/PROJ-1?")) return { status: 200, corpo: { fields: { summary: "Disco cheio no SRV123", assignee: { accountId: estado.dono, displayName: "Ana" },
      status: { name: estado.status, statusCategory: { key: estado.categoria } }, customfield_10001: { id: "t-plat", name: "PLATAFORMA" }, labels: [] } } };
    if (r.url === "/rest/api/2/issue/PROJ-1/transitions" && r.metodo === "GET")
      return { status: 200, corpo: { transitions: estado.status === "Não iniciado" ? [{ id: "11", name: "Iniciar atendimento" }] : [{ id: "71", name: "Transferir chamado" }] } };
    if (r.url === "/rest/api/2/issue/PROJ-1/transitions" && r.metodo === "POST") { if (r.corpo.transition.id === "11") estado.status = "Em andamento"; return { status: 204 }; }
    if (r.url === "/rest/api/2/issue/PROJ-1" && r.metodo === "PUT") return { status: 204 };
    if (r.url.startsWith("/rest/api/3/user/search")) return { status: 200, corpo: [{ accountId: "id-rui", displayName: "Rui Cliente", accountType: "atlassian" }] };
    return { status: 404, corpo: {} };
  };
}

test("textoParaWiki: um parágrafo por linha e menção resolvida em fronteira de palavra", () => {
  assert.equal(textoParaWiki("Oi @Rui Cliente\ne @Ruivo", new Map([["Rui Cliente", "id-rui"]])), "Oi [~accountid:id-rui]\n\ne @Ruivo");
});

test("validarProposta e times: chave, time do próprio time recusado, tamanhos", async () => {
  const j = await jiraFalso(() => ({ status: 404 }));
  try {
    const mapa = lerMapaChamados(pasta(j.base))!;
    const times = lerTimes(mapa, pasta(j.base));
    assert.throws(() => validarProposta(mapa, times, { chave: "x", time: "REDES", motivo: "m".repeat(20), comentario: "c".repeat(20) }), PropostaInvalida);
    assert.throws(() => validarProposta(mapa, times, { chave: "PROJ-1", time: "plataforma", motivo: "m".repeat(20), comentario: "c".repeat(20) }), /próprio time/);
    assert.throws(() => validarProposta(mapa, times, { chave: "PROJ-1", time: "INEXISTENTE", motivo: "m".repeat(20), comentario: "c".repeat(20) }), /REDES/);
    assert.throws(() => validarProposta(mapa, times, { chave: "PROJ-1", time: "seguranca", motivo: "curto", comentario: "c".repeat(20) }), /motivo/);
    assert.equal(validarProposta(mapa, times, { chave: "proj-1", time: "seguranca", motivo: "m".repeat(20), comentario: "c".repeat(20) }).time.id, "t-seg");
  } finally { j.s.close(); }
});

test("propor e executar: entra em atendimento, transfere com time e comentário, aplica o rótulo; segunda aprovação não age", async () => {
  const estado = { status: "Não iniciado", dono: "id-ana", categoria: "new" };
  const j = await jiraFalso(regrasJira(estado));
  const b = bancoFalso();
  const eventos: any[] = [];
  try {
    const p = pasta(j.base);
    const deps: any = { mapa: lerMapaChamados(p)!, pasta: p, q: b.q, extras: { aoEncaminhar: async (...a: any[]) => { eventos.push(a); } } };
    const r = await propor(deps, { chave: "PROJ-1", time: "REDES", motivo: "a causa medida é a rede", comentario: "Oi @Rui Cliente, segue para redes." });
    assert.equal(b.linhas[0].host, "SRV123");
    await assert.rejects(propor(deps, { chave: "PROJ-1", time: "REDES", motivo: "a causa medida é a rede", comentario: "Oi, segue para redes." }), /já existe/);
    const [e1, e2] = await Promise.all([executar(deps, r.id), executar(deps, r.id).catch((e) => e)]);
    assert.equal(e1.status, "encaminhado");
    assert.ok(e2 instanceof PropostaInvalida);
    const posts = j.pedidos.filter((x) => x.metodo !== "GET").map((x) => `${x.metodo} ${x.url} ${JSON.stringify(x.corpo)}`);
    assert.equal(posts.length, 3);
    assert.match(posts[0], /"id":"11"/);
    assert.match(posts[1], /"id":"71".*"customfield_10001":"t-redes".*\[~accountid:id-rui\]/);
    assert.match(posts[2], /PUT .*plataforma-encaminhado/);
    assert.equal(eventos.length, 1);
  } finally { j.s.close(); }
});

test("chamado que mudou de dono entre a proposta e a aprovação: nada no Jira, status erro", async () => {
  const estado = { status: "Em andamento", dono: "id-ana", categoria: "indeterminate" };
  const j = await jiraFalso(regrasJira(estado));
  const b = bancoFalso();
  try {
    const p = pasta(j.base);
    const deps: any = { mapa: lerMapaChamados(p)!, pasta: p, q: b.q };
    const r = await propor(deps, { chave: "PROJ-1", time: "REDES", motivo: "a causa medida é a rede", comentario: "Segue para o time de redes." });
    estado.dono = "id-bia";
    const x = await executar(deps, r.id);
    assert.equal(x.status, "erro");
    assert.match(x.erro, /não está mais em seu nome/);
    assert.equal(j.pedidos.filter((y) => y.metodo !== "GET").length, 0);
    assert.equal((await recusar(deps, r.id, "ok")).status, "recusado");
    await assert.rejects(recusar(deps, r.id, "de novo"), PropostaInvalida);
  } finally { j.s.close(); }
});

// ---- Revisão final do 3B ----
test("re-aprovar depois de erro com o chamado já no time de destino: não transfere de novo", async () => {
  const estado = { status: "Em andamento", dono: "id-ana", categoria: "indeterminate" };
  const regras = regrasJira(estado);
  let timeAtual = "t-plat";
  let falharRotulo = true;
  const j = await jiraFalso((r) => {
    if (r.url.startsWith("/rest/api/2/issue/PROJ-1?")) { const x: any = regras(r); x.corpo.fields.customfield_10001 = { id: timeAtual, name: timeAtual }; return x; }
    if (r.url === "/rest/api/2/issue/PROJ-1/transitions" && r.metodo === "POST") { timeAtual = "t-redes"; return { status: 204 }; }
    if (r.url === "/rest/api/2/issue/PROJ-1" && r.metodo === "PUT") return falharRotulo ? { status: 500, corpo: {} } : { status: 204 };
    return regras(r);
  });
  const b = bancoFalso();
  try {
    const p = pasta(j.base);
    const deps: any = { mapa: lerMapaChamados(p)!, pasta: p, q: b.q };
    const r = await propor(deps, { chave: "PROJ-1", time: "REDES", motivo: "a causa medida é a rede", comentario: "Segue para o time de redes." });
    assert.equal((await executar(deps, r.id)).status, "erro");
    falharRotulo = false;
    const x = await executar(deps, r.id);
    assert.equal(x.status, "encaminhado");
    assert.equal(j.pedidos.filter((y) => y.metodo === "POST").length, 1, "uma transição só");
  } finally { j.s.close(); }
});

test("chamado concluído entre a proposta e a aprovação: nada no Jira", async () => {
  const estado = { status: "Em andamento", dono: "id-ana", categoria: "indeterminate" };
  const j = await jiraFalso(regrasJira(estado));
  const b = bancoFalso();
  try {
    const p = pasta(j.base);
    const deps: any = { mapa: lerMapaChamados(p)!, pasta: p, q: b.q };
    const r = await propor(deps, { chave: "PROJ-1", time: "REDES", motivo: "a causa medida é a rede", comentario: "Segue para o time de redes." });
    estado.categoria = "done";
    const x = await executar(deps, r.id);
    assert.equal(x.status, "erro");
    assert.equal(j.pedidos.filter((y) => y.metodo !== "GET").length, 0);
  } finally { j.s.close(); }
});
