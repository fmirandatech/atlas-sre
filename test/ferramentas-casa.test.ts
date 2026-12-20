import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acoesDaCasa } from "../src/mcp/ferramentas-casa.ts";
import { lerRegistro } from "../src/registro.ts";

function montar(aprova: boolean, git?: (args: string[]) => Promise<void>, pontes: any[] = []) {
  const base = mkdtempSync(join(tmpdir(), "casa-ferr-")), home = join(base, "home");
  const proj = join(home, "Projects", "loja"); mkdirSync(join(proj, ".git"), { recursive: true }); writeFileSync(join(proj, "CLAUDE.md"), "x");
  const pedidos: string[] = [], detalhes: string[] = [], chamadas: string[][] = [], mise: string[][] = [];
  const a = acoesDaCasa({ home, cfg: join(base, "cfg"), registro: join(base, "pacotes.yaml"), raizAtlas: join(base, "atlas"), origem: "http://localhost:8780",
    systemctl: async (x) => { chamadas.push(x); return ""; }, confirmar: async (resumo, detalhe) => { pedidos.push(resumo); detalhes.push(detalhe); return { aprovada: aprova, conta: aprova ? "ana" : null }; }, portaLivre: () => true, git,
    salvarPonte: async (conta, p, pacote) => { pontes.push(pacote ? [conta, p, pacote] : [conta, p]); },
    mise: async (args) => { mise.push(args); },
    lerPonte: async (pacote) => ({ conta: "ana", funcao: pacote ? "techlead" : "devops", ponte: null, funcao_geral: "devops", do_pacote: !!pacote }) });
  return { a, proj, base, pedidos, detalhes, chamadas, mise };
}

test("as ferramentas do Imediato", () => {
  assert.deepEqual(Object.keys(montar(true).a).sort(), ["atlas_abrir_missao", "atlas_catalogo", "atlas_clonar_repositorio", "atlas_criar_agente", "atlas_criar_pacote", "atlas_definir_board", "atlas_desligar_mcp", "atlas_instalar_cli", "atlas_integracoes", "atlas_ler_pasta", "atlas_liberar_mcp", "atlas_minha_ponte", "atlas_montar_ponte", "atlas_montar_tripulacao", "atlas_pacotes", "atlas_pastas"]);
});

test("criar pacote: pede confirmação; negado, nada muda; aprovado, registra e ativa", async () => {
  const n = montar(false);
  assert.match(await n.a.atlas_criar_pacote({ pasta: n.proj }), /não confirmou/);
  assert.equal(lerRegistro(join(n.base, "pacotes.yaml")).length, 0);
  assert.match(n.pedidos[0], /Criar o pacote loja/);
  assert.match(n.detalhes[0], /Abre em http:\/\/localhost:8780\/loja\/\./);
  const s = montar(true);
  assert.match(await s.a.atlas_pastas({}), /loja/);
  assert.match(await s.a.atlas_criar_pacote({ pasta: s.proj }), /criado/);
  assert.deepEqual(s.chamadas[0], ["start", "--no-block", "atlas-provisionar@loja.service"]);
  assert.match(await s.a.atlas_pacotes({}), /loja.*http:\/\/localhost:8780\/loja\//s);
});

test("tripulação e agente novo: confirmados e gravados na pasta do pacote", async () => {
  const s = montar(true);
  await s.a.atlas_criar_pacote({ pasta: s.proj });
  assert.match(await s.a.atlas_catalogo({}), /revisor-de-mr/);
  assert.match(await s.a.atlas_montar_tripulacao({ pacote: "loja", agentes: ["revisor-de-mr", "documentador"] }), /revisor-de-mr/);
  assert.ok(existsSync(join(s.proj, ".atlas", "agentes", "revisor-de-mr.md")));
  assert.match(await s.a.atlas_criar_agente({ pacote: "loja", id: "designer", nome: "Designer", cargo: "UI", descricao: "cuida da interface", instrucoes: "Revise a interface." }), /designer/);
  assert.ok(existsSync(join(s.proj, ".atlas", "agentes", "designer.md")));
  assert.match(await s.a.atlas_montar_tripulacao({ pacote: "nao-existe", agentes: ["revisor-de-mr"] }), /não existe/);
});

test("clonar repositório: endereço válido, destino em ~/Projects, confirmação antes; endereço ruim é recusado", async () => {
  const { destinoDoClone } = await import("../src/mcp/ferramentas-casa.ts");
  assert.deepEqual(destinoDoClone("https://github.com/exemplo/loja.git", "/h"), { nome: "loja", pasta: "/h/Projects/loja" });
  assert.deepEqual(destinoDoClone("git@gitlab.exemplo.com:time/infra-lab.git", "/h"), { nome: "infra-lab", pasta: "/h/Projects/infra-lab" });
  assert.equal(destinoDoClone("file:///etc", "/h"), null);
  assert.equal(destinoDoClone("https://github.com/x/y; rm -rf /", "/h"), null);
  assert.equal(destinoDoClone("--upload-pack=x", "/h"), null);
  const clones: string[][] = [];
  const s = montar(true, async (args: string[]) => { clones.push(args); });
  const r = await s.a.atlas_clonar_repositorio({ url: "https://github.com/exemplo/loja2.git" });
  assert.match(r, /loja2/);
  assert.match(s.pedidos.at(-1)!, /Clonar/);
  assert.deepEqual(clones[0].slice(0, 2), ["clone", "--"]);
  const n = montar(false, async () => {});
  assert.match(await n.a.atlas_clonar_repositorio({ url: "https://github.com/exemplo/loja3.git" }), /não confirmou/);
});

test("a busca de pastas não oferece a pasta do código do Atlas", async () => {
  const { pastasComProjeto } = await import("../src/core/descoberta-pastas.ts");
  const home = mkdtempSync(join(tmpdir(), "pp-atlas-"));
  const atlas = join(home, "atlas"); mkdirSync(join(atlas, ".git"), { recursive: true }); writeFileSync(join(atlas, "CLAUDE.md"), "x");
  assert.deepEqual(pastasComProjeto(home, [], 30, [atlas]), []);
});


test("montar a Ponte: papel e painéis válidos, confirmados, gravados para quem confirmou", async () => {
  const pontes: any[] = [];
  const s = montar(true, undefined, pontes);
  assert.match(await s.a.atlas_montar_ponte({ papel: "astronauta" }), /papel/);
  assert.match(await s.a.atlas_montar_ponte({ paineis: ["missoes", "nao-existe"] }), /nao-existe/);
  assert.match(await s.a.atlas_montar_ponte({ papel: "dev", paineis: ["missoes", "transmissao"] }), /Tela inicial montada/);
  assert.deepEqual(pontes, [["ana", { funcao: "dev", ponte: ["missoes", "transmissao"] }]]);
  const n = montar(false, undefined, []);
  assert.match(await n.a.atlas_montar_ponte({ papel: "dev" }), /não confirmou/);
});

test("montar a Ponte por pacote: grava só no pacote; pacote que não existe é recusado; voltar ao geral limpa", async () => {
  const pontes: any[] = [];
  const s = montar(true, undefined, pontes);
  assert.match(await s.a.atlas_criar_pacote({ pasta: s.proj }), /loja/);
  assert.match(await s.a.atlas_montar_ponte({ pacote: "nao-existe", papel: "dev" }), /não existe/);
  assert.match(await s.a.atlas_montar_ponte({ pacote: "loja", papel: "dev" }), /loja/);
  assert.match(s.pedidos.at(-1)!, /loja/);
  assert.match(await s.a.atlas_montar_ponte({ pacote: "loja", voltar_ao_geral: true }), /geral/);
  assert.match(await s.a.atlas_montar_ponte({ voltar_ao_geral: true }), /pacote/);
  assert.deepEqual(pontes, [["ana", { funcao: "dev", ponte: null }, "loja"], ["ana", { limpar: true }, "loja"]]);
});


test("catálogo por papel: traz os papéis e filtra", async () => {
  const s = montar(true);
  const tudo = await s.a.atlas_catalogo({});
  assert.match(tudo, /implementador/); assert.match(tudo, /papéis: techlead, dev/);
  const so = await s.a.atlas_catalogo({ papel: "gerente" });
  assert.match(so, /relator-de-status/); assert.doesNotMatch(so, /implementador/);
});

test("montar a Ponte com papel e pacote sugere a tripulação do papel, dizendo o que falta", async () => {
  const s = montar(true);
  await s.a.atlas_criar_pacote({ pasta: s.proj });
  await s.a.atlas_montar_tripulacao({ pacote: "loja", agentes: ["revisor-de-mr"] });
  const r = await s.a.atlas_montar_ponte({ pacote: "loja", papel: "techlead" });
  assert.match(r, /Equipe de agentes de Tech lead/);
  assert.match(r, /falta: implementador, testes, documentador, vigia-de-pipeline/);
  assert.match(r, /atlas_montar_tripulacao/);
});

test("minha Ponte: lê o papel geral e o do pacote, com a tripulação do pacote", async () => {
  const s = montar(true);
  await s.a.atlas_criar_pacote({ pasta: s.proj });
  await s.a.atlas_montar_tripulacao({ pacote: "loja", agentes: ["implementador"] });
  const geral = await s.a.atlas_minha_ponte({});
  assert.match(geral, /papel geral: DevOps/);
  const doPac = await s.a.atlas_minha_ponte({ pacote: "loja" });
  assert.match(doPac, /no pacote loja: Tech lead \(escolhido para este pacote\)/);
  assert.match(doPac, /equipe de agentes: implementador/);
  mkdirSync(join(s.proj, ".claude", "agents"), { recursive: true });
  writeFileSync(join(s.proj, ".claude", "agents", "do-time.md"), "---\nname: Do time\n---\nx");
  assert.match(await s.a.atlas_minha_ponte({ pacote: "loja" }), /equipe de agentes: implementador, do-time/, "os agentes do projeto também contam");
  assert.match(await s.a.atlas_minha_ponte({ pacote: "nao-existe" }), /não existe/);
});

test("integrações pelo Imediato: board e desligar MCP gravam no pacote.yaml com cartão; instalar CLI só gh ou glab, pelo mise", async () => {
  const s = montar(true);
  await s.a.atlas_criar_pacote({ pasta: s.proj });
  assert.match(await s.a.atlas_definir_board({ pacote: "loja", tipo: "trello" }), /board desconhecido/);
  assert.match(await s.a.atlas_definir_board({ pacote: "loja", tipo: "jira" }), /jira/);
  assert.match(await s.a.atlas_desligar_mcp({ pacote: "loja", nome: "atlas", desligado: true }), /não pode ser desligado/);
  assert.match(await s.a.atlas_desligar_mcp({ pacote: "loja", nome: "claude.ai Gmail", desligado: true }), /desligado/);
  const { readFileSync } = await import("node:fs");
  const y = readFileSync(join(s.proj, ".atlas", "pacote.yaml"), "utf8");
  assert.match(y, /tipo: jira/); assert.match(y, /claude\.ai Gmail/);
  assert.match(await s.a.atlas_instalar_cli({ cli: "curl" }), /só gh ou glab/);
  assert.match(await s.a.atlas_instalar_cli({ cli: "gh" }), /instalado/);
  assert.deepEqual(s.mise, [["use", "-g", "gh@latest"]]);
  assert.ok(s.pedidos.some((p) => /Instalar o gh/.test(p)));
});

test("liberar MCP do usuário num pacote: só os que existem no Claude Code da pessoa, com cartão", async () => {
  const s = montar(true);
  await s.a.atlas_criar_pacote({ pasta: s.proj });
  assert.match(await s.a.atlas_liberar_mcp({ pacote: "loja", nome: "nao-existe", liberado: true }), /não está no seu Claude Code/);
  const { writeFileSync, readFileSync } = await import("node:fs");
  writeFileSync(join(s.base, "home", ".claude.json"), JSON.stringify({ mcpServers: { grafana: { command: "g" } } }));
  assert.match(await s.a.atlas_liberar_mcp({ pacote: "loja", nome: "grafana", liberado: true }), /liberado/);
  assert.match(readFileSync(join(s.proj, ".atlas", "pacote.yaml"), "utf8"), /liberados:\n\s+- grafana/);
  assert.ok(s.pedidos.some((p) => /Liberar o MCP grafana/.test(p)));
});

function comMissao(o: { aprova?: boolean; conferir?: any; entregas?: any[]; guardada?: number | null; demora?: number } = {}) {
  const base = mkdtempSync(join(tmpdir(), "casa-missao-")), cartoes: any[] = [], entregues: number[] = [], registros: any[] = [], esperas: number[] = [];
  let relogio = 0;
  const fila = [...(o.entregas ?? [{ status: 201, corpo: { id: 7, pacote_nome: "Loja", link: "http://localhost:8780/loja/#missao-7" } }])];
  const pedido = { pacote: "loja", pacote_nome: "Loja", agente: "revisor", agente_nome: "Revisor", modo: "propoe", modo_nome: "pergunta", pedido: "revise o MR" };
  const a = acoesDaCasa({ home: base, cfg: base, registro: join(base, "p.yaml"), raizAtlas: base, origem: "http://localhost:8780", systemctl: async () => "",
    confirmar: async () => { throw new Error("este cartão é próprio"); },
    missao: {
      conferir: async () => o.conferir ?? { status: 200, corpo: pedido },
      aprovadaSemEntrega: async () => o.guardada ?? null,
      confirmar: async (resumo, p) => { cartoes.push([resumo, p]); return { aprovada: o.aprova ?? true, observacao: o.aprova === false ? "agora não" : null, id: 12 }; },
      entregar: async (id) => { entregues.push(id); relogio += o.demora ?? 0; return fila.length > 1 ? fila.shift() : fila[0]; },
      registrar: async (...x) => { registros.push(x); },
      esperar: async (ms) => { esperas.push(ms); relogio += ms; }, agora: () => relogio,
    } });
  return { abrir: () => a.atlas_abrir_missao({ pacote: "loja", agente: "revisor", pedido: "revise o MR" }), cartoes, entregues, registros, esperas, pedido };
}

test("abrir missão: o cartão leva o pedido conferido; aprovado, volta só o número e o link, e fica na trilha", async () => {
  const s = comMissao();
  const r = await s.abrir();
  assert.deepEqual(s.cartoes, [["Abrir uma missão no pacote Loja (loja) para Revisor (@revisor)?", s.pedido]]);
  assert.deepEqual(s.entregues, [12]);
  assert.match(r, /^Missão 7 aberta em Loja: http:\/\/localhost:8780\/loja\/#missao-7\./);
  assert.deepEqual(s.registros, [[12, s.pedido, { id: 7, pacote_nome: "Loja", link: "http://localhost:8780/loja/#missao-7" }]]);
});

test("abrir missão: negado não entrega; recusa na conferência nem abre cartão", async () => {
  const n = comMissao({ aprova: false });
  assert.match(await n.abrir(), /não confirmou: agora não/);
  assert.deepEqual([n.entregues.length, n.registros.length], [0, 0]);
  const c = comMissao({ conferir: { status: 400, corpo: { erro: "o pacote não tem esse agente" } } });
  assert.match(await c.abrir(), /não tem esse agente/);
  assert.equal(c.cartoes.length, 0);
});

test("abrir missão: destino fora do ar tenta de novo por até 1 minuto, com a mesma aprovação, e explica", async () => {
  const fora = { status: 502, corpo: { erro: "o pacote de destino não respondeu", tentar: true } };
  const volta = comMissao({ entregas: [fora, fora, { status: 201, corpo: { id: 7, pacote_nome: "Loja", link: "l" } }] });
  assert.match(await volta.abrir(), /Missão 7/);
  assert.deepEqual(volta.entregues, [12, 12, 12]);
  const nunca = comMissao({ entregas: [fora] });
  const r = await nunca.abrir();
  assert.match(r, /não respondeu/); assert.match(r, /sem outro cartão/);
  assert.equal(nunca.esperas.reduce((x, y) => x + y, 0), 60_000);
  assert.equal(nunca.registros.length, 0);
  const lento = comMissao({ entregas: [fora], demora: 30_000 });   // cada tentativa trava 30 s: o prazo é de relógio
  await lento.abrir();
  assert.equal(lento.entregues.length, 2);
  const recusa = comMissao({ entregas: [{ status: 404, corpo: { erro: "a conta não tem acesso a ele" } }] });
  assert.match(await recusa.abrir(), /não tem acesso/);
  assert.equal(recusa.entregues.length, 1);
});

test("abrir missão: aprovação que ainda não foi entregue é reaproveitada, sem cartão novo", async () => {
  const s = comMissao({ guardada: 9 });
  assert.match(await s.abrir(), /Missão 7/);
  assert.deepEqual([s.cartoes.length, s.entregues], [0, [9]]);
});

test("abrir missão: sem a entrada, explica em vez de falhar", async () => {
  assert.match(await montar(true).a.atlas_abrir_missao({ pacote: "loja", agente: "x", pedido: "y" }), /sem a entrada/);
});
