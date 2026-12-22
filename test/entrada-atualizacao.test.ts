/** The daily check for a new version: when it asks GitHub, what it keeps and who postponed what. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarAtualizacao, type EstadoDaBusca, type GuardaDaAtualizacao } from "../src/entrada/atualizacao.ts";
import type { Release } from "../src/entrada/versoes.ts";

const HORA = 3600_000;
function montar(o: { versao?: string; estado?: Partial<EstadoDaBusca>; buscar?: () => Promise<Release[]> } = {}) {
  let agora = Date.parse("2027-01-10T12:00:00Z"), pedidos = 0;
  let estado: EstadoDaBusca = { ligada: true, canal: null, verificado_em: null, tentado_em: null, erro: null, releases: [], ...o.estado };
  const adiadas = new Map<string, { versao: string; ate: string }>();
  const guarda: GuardaDaAtualizacao = {
    async ler() { return structuredClone(estado); },
    async gravar(m) { estado = { ...estado, ...m }; },
    async adiada(conta) { return adiadas.get(conta) ?? null; },
    async adiar(conta, versao, ate) { adiadas.set(conta, { versao, ate }); },
  };
  const a = criarAtualizacao({
    versao: o.versao ?? "0.1.0-beta.1", raiz: "/srv/o atlas", guarda, agora: () => agora,
    buscar: async () => { pedidos++; return o.buscar ? o.buscar() : [{ versao: "0.1.0-beta.2", publicada_em: "2027-01-10T00:00:00Z", texto: "### Português\n\n- novo" }]; },
  });
  return { a, passar: (ms: number) => { agora += ms; }, pedidos: () => pedidos, estado: () => estado };
}

test("asks once a day, and shows the new version with its summary", async () => {
  const m = montar();
  await m.a.rodada(); await m.a.rodada();
  assert.equal(m.pedidos(), 1);
  const v = await m.a.ver("ana");
  assert.equal(v.atual, "0.1.0-beta.1");
  assert.deepEqual([v.nova?.versao, v.nova?.resumo, v.avisar], ["0.1.0-beta.2", "- novo", true]);
  assert.equal(v.nova?.endereco, "https://github.com/fmirandatech/atlas-sre/releases/tag/v0.1.0-beta.2");
  m.passar(23 * HORA); await m.a.rodada(); assert.equal(m.pedidos(), 1);
  m.passar(2 * HORA); await m.a.rodada(); assert.equal(m.pedidos(), 2);
});

test("turned off: never asks by itself, says nothing, and still checks when the person asks", async () => {
  const m = montar({ estado: { ligada: false } });
  await m.a.rodada();
  assert.equal(m.pedidos(), 0);
  await m.a.procurar();
  assert.equal(m.pedidos(), 1);
  const v = await m.a.ver("ana");
  assert.equal(v.nova?.versao, "0.1.0-beta.2");
  assert.equal(v.avisar, false);
});

test("later: silent for a day for that account only, and a newer version speaks again", async () => {
  const m = montar(); await m.a.rodada();
  await m.a.adiar("ana", "0.1.0-beta.2");
  assert.equal((await m.a.ver("ana")).avisar, false);
  assert.equal((await m.a.ver("bia")).avisar, true);
  m.passar(25 * HORA);
  assert.equal((await m.a.ver("ana")).avisar, true);
  await m.a.adiar("ana", "0.1.0-beta.2");
  m.estado().releases.push({ versao: "0.1.0-beta.3", publicada_em: null, texto: "" });
  assert.equal((await m.a.ver("ana")).avisar, true);
});

test("later only accepts the version that is on offer", async () => {
  const m = montar(); await m.a.rodada();
  await assert.rejects(m.a.adiar("ana", "9.9.9"), /não é a versão/);
});

test("a failure keeps what was known, says why, and tries again in an hour, not in every round", async () => {
  let cai = false;
  const m = montar({ buscar: async () => { if (cai) throw new Error("sem rede"); return [{ versao: "0.1.0-beta.2", publicada_em: null, texto: "" }]; } });
  await m.a.rodada();
  const antes = m.estado().verificado_em;
  cai = true; m.passar(25 * HORA); await m.a.rodada(); await m.a.rodada();
  assert.equal(m.pedidos(), 2);
  const v = await m.a.ver("ana");
  assert.equal(v.erro, "sem rede"); assert.equal(v.nova?.versao, "0.1.0-beta.2"); assert.equal(v.verificado_em, antes);
  cai = false; m.passar(HORA + 1); await m.a.rodada();
  assert.equal(m.pedidos(), 3); assert.equal((await m.a.ver("ana")).erro, null);
});

test("check now twice in a row asks GitHub once", async () => {
  const m = montar();
  await Promise.all([m.a.procurar(), m.a.procurar()]); await m.a.procurar();
  assert.equal(m.pedidos(), 1);
  m.passar(61_000); await m.a.procurar();
  assert.equal(m.pedidos(), 2);
});

test("the channel comes from the installed version until the person chooses", async () => {
  const m = montar({ versao: "0.1.0", estado: { releases: [{ versao: "0.2.0-beta.1", publicada_em: null, texto: "" }] } });
  assert.deepEqual([(await m.a.ver("ana")).canal, (await m.a.ver("ana")).nova], ["estavel", null]);
  await m.a.configurar({ canal: "beta" });
  assert.equal((await m.a.ver("ana")).nova?.versao, "0.2.0-beta.1");
  await assert.rejects(m.a.configurar({ canal: "outro" as any }), /canal/);
  await assert.rejects(m.a.configurar({ ligada: "sim" as any }), /ligada/);
});

test("after updating, the notice goes away by itself", async () => {
  const releases = [{ versao: "0.1.0-beta.2", publicada_em: null, texto: "" }];
  assert.equal((await montar({ versao: "0.1.0-beta.2", estado: { releases } }).a.ver("ana")).nova, null);
});

test("the terminal command quotes the folder", async () => {
  assert.equal((await montar().a.ver("ana")).comando, "cd '/srv/o atlas' && git pull && ./instalar.sh");
});
