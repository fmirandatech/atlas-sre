#!/usr/bin/env node
/**
 * atlas-core: o orquestrador do Atlas v2 (127.0.0.1:8789). Único processo que age.
 * A UI só pede; o core decide se pode, e as ações de ambiente ainda passam pelo
 * portão do atlas-mcp.
 *
 * Aceita só requisições com Origin do painel (mesma regra do antigo agentd).
 *
 *   GET  /agentes                     papéis, times e o geral, com motores disponíveis
 *   GET  /missoes                     últimas missões
 *   POST /missoes                     {pedido, agente, motor?, autonomia?, contexto_tipo?, contexto_ref?, teto_usd?}
 *   GET  /missoes/:id                 missão + eventos
 *   POST /missoes/:id/intervir        {texto}  (rodando: entra na sessão; encerrada: continua, se o motor permite)
 *   POST /missoes/:id/interromper
 *   GET  /aprovacoes                  pendentes
 *   POST /aprovacoes/:id              {decisao: aprovar|negar, observacao?}
 *   GET  /estacoes                    frota de serviços
 *   GET  /trabalho, POST /missoes/:id/trabalho/descartar   cópias de trabalho (plano 10)
 *   GET  /integracoes, /integracoes/mcps; POST /integracoes/mcp|board|verificar   aba Integrações (plano 11)
 *   GET  /caminhos?q=                 sugestões para o @ da conversa (pasta do pacote; no Atlas, as pastas do HOME)
 *   GET  /repo/prs?de=revisar|meus|parados, /repo/ci, /repo/issues   o repositório do pacote pelo gh/glab (só leitura)
 *   POST /estacoes/:id/:acao          disparar | pausar | retomar
 *   GET  /estacoes/:id/log
 *   GET  /transmissao[?missao=ID]     SSE com cada evento novo (LISTEN atlas_eventos)
 *   /conversas...                     chat v1 (compatibilidade)
 */
import { createServer, type ServerResponse } from "node:http";
import pg from "pg";
import { config, INSTANCIA } from "../config.ts";
import { q, pool } from "../db/client.ts";
import { migrate } from "../db/migrate.ts";
import { registrarEvento } from "./eventos.ts";
import { ouvirAtividade } from "./atividade.ts";
import { receberAnexo, conferirAnexos, AnexoInvalido, MAX_BYTES } from "./anexos.ts";
import { decidirPlano } from "./missoes.ts";
import { agentes, criarMissao, MissaoDuplicada, intervir, interromper, mudarModo, continuar, processarFila, recuperarAoIniciar, estaAtiva, MOTORES } from "./missoes.ts";
import { assumir, configAssumir, rotuloDoModo, argvComPacote, cmdComPacote } from "./assumir.ts";
import { estadoDasEstacoes, controlar, logDaEstacao, ESTACOES } from "./estacoes.ts";
import { atlasConfig } from "./configuracao.ts";
import { resumoDosPacotes, doPacote } from "./pacote.ts";
import { rotasDoNucleo } from "./config-nucleo.ts";
import { rotasEsteira } from "./esteira/rotas.ts";
import { tratarConversas, cors, corpo, json } from "../agentd/server.ts";
import { hostPermitido, guardaDaEntrada, contaDaEntrada, chamadaDaEntrada, dispensaCors } from "../dashboard/origem.ts";
import { segredoPreguicoso } from "../entrada/segredo.ts";
import { comConta, contaAtual } from "./conta-atual.ts";
import { encerrarNosSinais } from "../encerrar.ts";
const segredoDaEntrada = segredoPreguicoso(INSTANCIA?.id);

const PORTA = config.core.port;

// ---- transmissão: LISTEN no Postgres -> SSE ------------------------------------------
type Ouvinte = { res: ServerResponse; missao: number | null };
const ouvintes = new Set<Ouvinte>();

async function escutarEventos() {
  const c = new pg.Client({
    host: config.db.host, port: config.db.port, database: config.db.database, user: config.db.user, password: config.db.password,
  });
  await c.connect();
  await c.query("LISTEN atlas_eventos");
  c.on("notification", async (n) => {
    try {
      const { id, missao_id } = JSON.parse(n.payload ?? "{}");
      const alvo = [...ouvintes].filter((o) => o.missao === null || o.missao === missao_id);
      if (!alvo.length) return;
      const [ev] = await q<any>(
        `SELECT e.id, e.missao_id, e.em, e.tipo, e.agente, e.dados, e.conta, m.estado AS missao_estado, m.titulo AS missao_titulo
           FROM atlas.eventos e JOIN atlas.missoes m ON m.id=e.missao_id WHERE e.id=$1`, [id]);
      for (const o of alvo) o.res.write(`event: evento\ndata: ${JSON.stringify(ev)}\n\n`);
    } catch { /* um evento perdido não derruba a transmissão */ }
  });
  // O Postgres caiu: volta a escutar, quantas vezes for preciso, até ele estar no ar.
  let caiu = false;
  const deNovo = () => setTimeout(() => void escutarEventos().catch(deNovo), 3000);
  c.on("error", () => { if (!caiu) { caiu = true; deNovo(); } });
}

// Sinais efêmeros (pensando, escrevendo, ferramenta): direto da missão para a transmissão.
ouvirAtividade((a) => {
  for (const o of ouvintes) if (o.missao === null || o.missao === a.missao_id) o.res.write(`event: atividade\ndata: ${JSON.stringify(a)}\n\n`);
});

// ---- servidor -----------------------------------------------------------------------------
await migrate();
await recuperarAoIniciar();
// Pedidos do terminal: conclui os decididos enquanto o core estava fora, e expira os sem resposta em 24 horas.
const { CATEGORIA_PEDIDO, decisaoRecusada } = await import("./pedidos.ts");
const depsConcluir = { agentes, criarMissao, mandarMensagem: async (id: number, texto: string) => (await intervir(id, texto)) || (await continuar(id, texto)) };
{
  const pb = await import("./pedidos-banco.ts");
  await pb.retomarPedidos(q, depsConcluir).catch((e) => console.error(`pedidos do terminal: ${e.message}`));
  setInterval(() => void pb.expirarPedidos(q, depsConcluir).catch(() => {}), 60_000).unref();
}
// Mensageiro (issue #15): resume what was decided while the core was down; every 30 s, hand the outbox to the entrada
// (requests to send, decisions and replies to take back); destination cards expire after 7 days.
const depsMensageiro = {
  agentes, criarMissao, ativa: (id: number) => estaAtiva(id),
  // The reply enters the conversation as the Mensageiro's, not as a person's.
  mandarMensagem: async (id: number, texto: string) => (await intervir(id, texto, [], "mensageiro")) || (await continuar(id, texto, [], "mensageiro")),
  podeContinuar: async (id: number) => { const [m] = await q<any>(`SELECT sessao, motor FROM atlas.missoes WHERE id=$1`, [id]); return !!m?.sessao && !!MOTORES[m.motor]?.capacidades.retomarNoTerminal; },
};
async function chamarEntrada(rota: string, chave: string): Promise<{ status: number; corpo: any }> {
  try {
    const r = await fetch(`http://127.0.0.1:${Number(process.env.ATLAS_ENTRADA_PORTA || 8780)}${rota}`, { method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { "content-type": "application/json", "x-atlas-entrada": segredoDaEntrada() ?? "", "x-atlas-pacote": INSTANCIA?.id ?? "" }, body: JSON.stringify({ chave }) });
    return { status: r.status, corpo: await r.json().catch(() => null) };
  } catch { return { status: 0, corpo: null }; }
}
{
  const mb = await import("./mensageiro-banco.ts");
  await mb.retomarMensageiro(q, depsMensageiro).catch((e) => console.error(`mensageiro: ${e.message}`));
  let ocupado = false;
  const rodada = async () => {
    if (ocupado || !INSTANCIA || !segredoDaEntrada()) return;
    ocupado = true;
    try {
      // One failing item never holds the others back.
      for (const x of await mb.paraEnviar(q)) {
        try {
          const r = await chamarEntrada("/entrada/interno/mensageiro/enviar", x.chave);
          // Refused for good (path closed, request gone): stop and say why (the entrada's own sentence); down: try later.
          const definitivo = r.status >= 400 && r.status < 500;
          await mb.marcarEnvio(q, x.chave, r.status >= 200 && r.status < 300, definitivo ? r.corpo?.erro : undefined, definitivo);
        } catch (e: any) { console.error(`mensageiro, envio ${x.chave}: ${e.message}`); }
      }
      for (const x of await mb.paraAvisar(q)) {
        try {
          const r = await chamarEntrada("/entrada/interno/mensageiro/avisar", x.chave);
          await mb.marcarAviso(q, x.chave, r.status >= 200 && r.status < 300, x.atualizado_em);
        } catch (e: any) { console.error(`mensageiro, aviso ${x.chave}: ${e.message}`); }
      }
    } catch (e: any) { console.error(`mensageiro: ${e.message}`); }
    finally { ocupado = false; }
  };
  setInterval(() => void rodada(), 30_000).unref();
  setInterval(() => void mb.expirarMensageiro(q, depsMensageiro).catch(() => {}), 60 * 60_000).unref();
  // Anything a crash left halfway (a card never raised, a reply never handed over) is picked up within 5 minutes.
  setInterval(() => void mb.retomarMensageiro(q, depsMensageiro).catch((e) => console.error(`mensageiro: ${e.message}`)), 5 * 60_000).unref();
}
await escutarEventos();

// Rotas declaradas pelos pacotes ("METODO /caminho/:param"), compiladas uma vez.
const { rotasChamados } = await import("./chamados/rotas.ts");
const { depsDoPacote } = await import("./chamados/deps.ts");
const { rotasDaTripulacao } = await import("./tripulacao.ts");
const { pastaDaMissao: pastaDaTripulacao } = await import("./motores/ambiente.ts");
const { rotasRepo, depsDoRepo } = await import("./repo/rotas.ts");
const { provedorDaPasta } = await import("./repo/provedor.ts");
let repositorioDoPacote: { provedor: string; url: string } | null | undefined;
const rotasDosPacotes = Object.entries({ ...rotasDoNucleo(() => atlasConfig), ...rotasDaTripulacao(pastaDaTripulacao), ...rotasRepo(await depsDoRepo()), ...(await import("./trabalho-rotas.ts")).rotasTrabalho(), ...(await import("./integracoes-rotas.ts")).rotasIntegracoes(), ...rotasEsteira(), ...(await doPacote.rotasCore()), ...rotasChamados(depsDoPacote), ...(await import("./alertas/chamado.ts")).rotasAlertas((await import("./alertas/chamado.ts")).depsDeAlertas) }).map(([chave, f]) => {
  const [metodo, padrao] = chave.split(" ");
  const nomes: string[] = [];
  const re = new RegExp("^" + padrao.replace(/:([a-z]+)/g, (_, n) => { nomes.push(n); return "([^/]+)"; }) + "$");
  return { metodo, re, nomes, f };
});

const server = createServer((req, res) => {
  const guarda = guardaDaEntrada(req.method ?? "GET", req.headers, { atras: config.entrada.atras, segredo: segredoDaEntrada(), entradaOrigem: config.entrada.origem, id: INSTANCIA?.id ?? "" });
  if (guarda !== "ok") {
    if (guarda === "recusar") res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("este pacote só atende pela entrada do Atlas");
    else res.writeHead(302, { location: guarda.redirecionar }).end();
    return;
  }
  void comConta(config.entrada.atras ? contaDaEntrada(req.headers, segredoDaEntrada()) : null, () => atender(req, res));
});

async function atender(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse): Promise<void> {
  try {
    if (INSTANCIA && !hostPermitido(req.headers.host, [PORTA])) { res.writeHead(421).end("endereço não aceito: use http://127.0.0.1:<porta>"); return; }
    if (!dispensaCors(req.headers, segredoDaEntrada(), config.entrada.atras) && !cors(req, res)) return;
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORTA}`);
    const caminho = url.pathname;
    if (await tratarConversas(req, res, url)) return;

    // Pedido de missão entre pacotes: só a entrada, com o segredo, mesmo num pacote que ainda atende sem ela.
    if (caminho.startsWith("/interno/")) {
      if (!chamadaDaEntrada(req.headers, segredoDaEntrada())) return json(res, 403, { erro: "só para a entrada do Atlas" });
      if (caminho.startsWith("/interno/mensageiro/")) {
        const mb = await import("./mensageiro-banco.ts");
        const { mensageiroInterno } = await import("./mensageiro-rotas.ts");
        const r = await mensageiroInterno({
          lerIda: (c) => mb.lerIda(q, c), lerRecebido: (c) => mb.lerRecebido(q, c),
          receberPedido: async (p) => {
            const x = await mb.receberPedido(q, depsMensageiro, p);
            // A card without a mission has no event: the alert (sound, notification) goes out here.
            if (x.novo) for (const o of ouvintes) if (o.missao === null) o.res.write(`event: aviso\ndata: ${JSON.stringify({ resumo: `Pedido do pacote ${p.origem.pacote_nome}`, terminal: `pacote ${p.origem.pacote}`, conta: p.aprovou })}\n\n`);
            return x;
          },
          receberRetorno: (x) => mb.receberRetorno(q, depsMensageiro, x),
        }, req.method ?? "GET", caminho, req.method === "POST" ? await corpo(req) : {});
        return r ? json(res, r.status, r.corpo) : json(res, 404, { erro: "não encontrado" });
      }
      if (caminho.startsWith("/interno/terminal/")) {
        const pb = await import("./pedidos-banco.ts");
        const { terminalInterno } = await import("./terminal-rotas.ts");
        let terminal = "terminal";
        try { terminal = decodeURIComponent(String(req.headers["x-atlas-terminal"] ?? "terminal")).slice(0, 60); } catch { /* nome ilegível */ }
        const r = await terminalInterno({
          pacote: { id: INSTANCIA?.id ?? "atlas", nome: INSTANCIA?.nome ?? "Atlas" }, origem: config.entrada.origem,
          agentes, missoes: () => pb.missoesParaOTerminal(q), missao: (n) => pb.missaoParaOTerminal(q, n),
          criarPedido: (p) => pb.criarPedido(q, p), pedido: (n, conta) => pb.lerPedido(q, n, conta),
          avisar: (a) => { for (const o of ouvintes) if (o.missao === null) o.res.write(`event: aviso\ndata: ${JSON.stringify(a)}\n\n`); },
          registrarTrilha: (x) => pb.registrarTrilhaDoTerminal(q, x),
        }, req.method ?? "GET", caminho, req.method === "POST" ? await corpo(req) : {}, { conta: contaAtual() ?? "", terminal });
        return r ? json(res, r.status, r.corpo) : json(res, 404, { erro: "não encontrado" });
      }
      const { pedidoInterno } = await import("./pedidos-rotas.ts");
      const r = await pedidoInterno({
        agentes, criarMissao,
        missaoDaChave: async (c) => { const [m] = await q<any>(`SELECT id, agente, pedido FROM atlas.missoes WHERE pedido_chave=$1`, [c]); return m ? { id: Number(m.id), agente: m.agente, pedido: m.pedido } : null; },
        aprovacao: async (id) => (await q<any>(`SELECT ferramenta, categoria, estado, conta, decidida_em, missao_id, pedido FROM atlas.aprovacoes WHERE id=$1`, [id]))[0],
        anotarPedido: async (id, dados) => (await import("./pedidos-banco.ts")).anotarRecebido(q, id, dados, contaAtual()),
      }, req.method ?? "GET", caminho, req.method === "POST" ? await corpo(req) : {});
      return r ? json(res, r.status, r.corpo) : json(res, 404, { erro: "não encontrado" });
    }

    // Só números, para o sino da Ponte de qualquer pacote (a única leitura entre pacotes).
    if (caminho === "/contagens" && req.method === "GET") {
      const { contar } = await import("./contagens.ts");
      return json(res, 200, { pacote: resumoDosPacotes().pacote_atual, ...(await contar()) });
    }

    // Quem é o operador, quais pacotes estão carregados e se é modo demonstração.
    if (caminho === "/sobre" && req.method === "GET") {
      if (repositorioDoPacote === undefined) { const r = provedorDaPasta(pastaDaTripulacao()); repositorioDoPacote = r ? { provedor: r.provedor, url: r.url } : null; }
      const resumo = resumoDosPacotes();
      const { recursosDasEstacoes } = await import("./integracoes.ts");
      const extras = recursosDasEstacoes({ estacoes: ESTACOES.length, acoes: doPacote.acoes.length, acoesExternas: doPacote.temAcoesExternas || doPacote.provedoresCI().length > 0, recursos: resumo.recursos ?? [], repositorio: repositorioDoPacote ?? null });
      return json(res, 200, { ...resumo, recursos: [...new Set([...(resumo.recursos ?? []), ...extras])], estacoes: ESTACOES.length, motor_padrao: atlasConfig.motores.padrao, repositorio: repositorioDoPacote });
    }

    // O @ da conversa: caminhos da pasta do pacote (no pacote Atlas, as pastas do HOME). Só nomes.
    if (caminho === "/caminhos" && req.method === "GET") {
      const { sugerirCaminhos } = await import("./caminhos.ts");
      const { SENSIVEIS_DO_HOME } = await import("../registro.ts");
      const { homedir } = await import("node:os");
      const casa = INSTANCIA?.id === "atlas";
      const q = String(url.searchParams.get("q") ?? "").slice(0, 500);
      return json(res, 200, { itens: sugerirCaminhos(casa ? { base: homedir(), q, modo: "casa", bloqueadas: SENSIVEIS_DO_HOME } : { base: pastaDaTripulacao(), q, modo: "pacote" }) });
    }

    // Primeiros passos (plano 7): o que já foi feito neste pacote e na instalação.
    if (caminho === "/primeiros-passos" && req.method === "GET") {
      const { existsSync, readFileSync, readdirSync } = await import("node:fs");
      const { join } = await import("node:path");
      const { lerRegistro } = await import("../registro.ts");
      const { tripulacaoDaPasta } = await import("./tripulacao.ts");
      const { pastaDaMissao } = await import("./motores/ambiente.ts");
      const cfg = process.env.ATLAS_SEGREDOS_DIR || join(process.env.HOME ?? "", ".config", "atlas");
      let agente: any = {}; try { agente = JSON.parse(readFileSync(join(cfg, "agente.json"), "utf8")); } catch { /* sem estado */ }
      const tripulacao = tripulacaoDaPasta(pastaDaMissao()).filter((m) => !m.oculto).length;
      const [n] = await q<any>(`SELECT (SELECT count(*) FROM atlas.missoes)::int AS missoes,
        (SELECT count(*) FROM atlas.aprovacoes WHERE categoria='harness' AND estado IN ('aprovada','negada'))::int AS permissoes`);
      let pacotes = 0; try { pacotes = lerRegistro().filter((r) => r.id !== "atlas").length; } catch { /* sem registro */ }
      return json(res, 200, { agente_conectado: !!agente.testado_em || !!config.agent.apiKey, pacotes_de_projeto: pacotes, tripulacao, missoes: n.missoes, permissoes_respondidas: n.permissoes, pacote: INSTANCIA?.id ?? "atlas" });
    }

    // Trilha (plano 6B): o que o agente fez, por missão e no pacote inteiro, com exportação.
    const tr = caminho.match(/^\/missoes\/(\d+)\/trilha$/);
    if (tr && req.method === "GET") {
      const { montarTrilha } = await import("./trilha.ts");
      const evs = await q<any>(`SELECT id, missao_id, em, tipo, agente, dados, conta FROM atlas.eventos WHERE missao_id=$1 AND tipo IN ('ferramenta','resultado','aprovacao','intervencao','subagente','pedido') ORDER BY id`, [Number(tr[1])]);
      return json(res, 200, { trilha: montarTrilha(evs) });
    }
    if (caminho === "/trilha" && req.method === "GET") {
      const { montarTrilha, paraCsv } = await import("./trilha.ts");
      const dias = Math.min(Math.max(Number(url.searchParams.get("dias")) || 7, 1), 90);
      const evs = await q<any>(`SELECT e.id, e.missao_id, e.em, e.tipo, e.agente, e.dados, e.conta FROM atlas.eventos e
         WHERE e.em > now() - make_interval(days => $1) AND e.tipo IN ('ferramenta','resultado','aprovacao','intervencao','subagente','pedido') ORDER BY e.id`, [dias]);
      const titulos = new Map((await q<any>(`SELECT id, titulo FROM atlas.missoes WHERE criada_em > now() - make_interval(days => $1 + 1)`, [dias])).map((m) => [Number(m.id), m.titulo]));
      const tipo = url.searchParams.get("tipo"), agente = url.searchParams.get("agente"), busca = (url.searchParams.get("busca") ?? "").toLowerCase();
      let itens = montarTrilha(evs).filter((i) => (!tipo || i.tipo === tipo) && (!agente || i.agente === agente)
        && (!busca || `${i.detalhe} ${i.ferramenta} ${i.resultado?.resumo ?? ""}`.toLowerCase().includes(busca)));
      // As chamadas do terminal (sem missão) entram na mesma linha do tempo.
      const { itemDoTerminal } = await import("./trilha.ts");
      const doTerminal = (await q<any>(`SELECT id, em, conta, terminal, ferramenta, resumo, erro, tipo, entrada FROM atlas.trilha_terminal WHERE em > now() - make_interval(days => $1) ORDER BY id`, [dias]))
        .map(itemDoTerminal).filter((i) => (!tipo || i.tipo === tipo) && (!agente || i.agente === agente) && (!busca || i.detalhe.toLowerCase().includes(busca)));
      itens = [...itens, ...doTerminal].sort((x, y) => x.em.localeCompare(y.em));
      itens = itens.slice(-2000).reverse();
      const formato = url.searchParams.get("formato");
      const nome = `trilha-${INSTANCIA?.id ?? "atlas"}-${new Date().toISOString().slice(0, 10)}`;
      if (formato === "csv") { res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${nome}.csv"` }); res.end("\ufeff" + paraCsv(itens)); return; }
      if (formato === "json") { res.writeHead(200, { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${nome}.json"` }); res.end(JSON.stringify(itens, null, 2)); return; }
      return json(res, 200, { trilha: itens.map((i) => ({ ...i, missao_titulo: titulos.get(i.missao_id) ?? null })) });
    }

    // Cartões de iniciativa: a tripulação sugere trabalho; só vira missão com o clique do operador.
    if (caminho === "/iniciativas" && req.method === "GET") {
      const { montarIniciativas } = await import("./iniciativas.ts");
      const nada = () => [] as any[];
      const falhas = await q<any>(`SELECT id, projeto_caminho, ref, job_nome, classe, dica, falhou_em, pipeline_id FROM atlas.esteira_falhas WHERE status='aberta' AND falhou_em > now() - interval '3 days' ORDER BY falhou_em DESC LIMIT 50`).catch(nada);
      const alertas = await q<any>(`SELECT chave, severidade, dados, chamado_key FROM atlas.alertas_grafana WHERE status='disparando' LIMIT 100`).catch(nada);
      const missoes = await q<any>(`SELECT contexto_tipo, contexto_ref FROM atlas.missoes WHERE contexto_tipo IN ('pipeline','grafana') AND criada_em > now() - interval '7 days'`).catch(nada);
      const disp = (await q<any>(`SELECT chave FROM atlas.iniciativas_dispensadas WHERE ate > now()`).catch(nada)).map((r) => r.chave);
      return json(res, 200, { iniciativas: montarIniciativas({ falhas, alertas, missoes, dispensadas: disp, tripulacao: agentes() }) });
    }
    if (caminho === "/iniciativas/dispensar" && req.method === "POST") {
      const b = await corpo(req);
      const chave = String(b?.chave ?? "");
      if (!/^(pipeline|grafana):[A-Za-z0-9._:-]{1,250}$/.test(chave)) return json(res, 400, { erro: "chave inválida" });
      await q(`INSERT INTO atlas.iniciativas_dispensadas (chave, ate, conta) VALUES ($1, now() + interval '24 hours', $2)
               ON CONFLICT (chave) DO UPDATE SET ate=EXCLUDED.ate, conta=EXCLUDED.conta`, [chave, contaAtual()]);
      return json(res, 200, { ok: true });
    }

    // Tripulação: cada agente com o seu estado (livre, trabalhando, esperando você).
    // Carga da tripulação (9C reduzida): por agente, o que está em andamento, o que espera a pessoa e o período.
    if (caminho === "/tripulacao/carga" && req.method === "GET") {
      const { cargaDaTripulacao } = await import("./carga.ts");
      const dias = Math.min(Math.max(Number(url.searchParams.get("dias")) || 7, 1), 90);
      const ms = await q<any>(`SELECT id, agente, estado, custo_usd, criada_em FROM atlas.missoes WHERE estado IN ('fila','rodando','aguardando') OR criada_em > now() - make_interval(days => $1)`, [dias]);
      const pend = (await q<any>(`SELECT DISTINCT missao_id FROM atlas.aprovacoes WHERE estado='pendente' AND missao_id IS NOT NULL`)).map((r) => r.missao_id);
      const nomes = new Map(agentes().map((a) => [a.id, a.nome]));
      return json(res, 200, { dias, carga: cargaDaTripulacao(ms, pend, dias).map((c) => ({ ...c, nome: nomes.get(c.agente) ?? c.agente })) });
    }
    // Estação Tripulação: os agentes e times que o pacote declara na configuração dele (fora de .atlas/agentes e .claude/agents).
    if (caminho === "/config/agentes/declarados" && req.method === "GET") {
      const { declaradosForaDosArquivos, tripulacaoDaPasta } = await import("./tripulacao.ts");
      const arquivos = tripulacaoDaPasta(pastaDaTripulacao()).map((m) => m.agente.id);
      return json(res, 200, { declarados: declaradosForaDosArquivos(agentes(), arquivos).map((a) => ({ id: a.id, nome: a.nome, tipo: a.tipo, cargo: a.cargo ?? null, cor: a.cor ?? null, avatar: a.avatar ?? null, descricao: a.descricao })) });
    }
    if (caminho === "/tripulacao" && req.method === "GET") {
      const { estadoDaTripulacao } = await import("./tripulacao.ts");
      const ags = agentes();
      const abertas = await q<any>(`SELECT id, agente, estado FROM atlas.missoes WHERE estado IN ('fila','rodando','aguardando')`);
      const pend = await q<any>(`SELECT missao_id FROM atlas.aprovacoes WHERE estado='pendente' AND missao_id IS NOT NULL`);
      const est = estadoDaTripulacao(ags, abertas, pend);
      return json(res, 200, { tripulacao: ags.map((a) => ({ id: a.id, nome: a.nome, tipo: a.tipo, cargo: a.cargo ?? null, cor: a.cor ?? null,
        avatar: a.avatar ? `/agentes/${a.id}/avatar` : null, descricao: a.descricao, autonomia_max: a.autonomiaMax ?? null, ...est[a.id] })) });
    }
    const av = caminho.match(/^\/agentes\/([a-z][a-z0-9-]{1,39})\/avatar$/);
    if (av && req.method === "GET") {
      const { pastaDosAgentes } = await import("./tripulacao.ts");
      const { pastaDaMissao } = await import("./motores/ambiente.ts");
      const a = agentes().find((x) => x.id === av[1]);
      if (!a?.avatar) return json(res, 404, { erro: "sem avatar" });
      const { readFileSync, statSync } = await import("node:fs");
      const arq = (await import("node:path")).join(pastaDosAgentes(pastaDaMissao()), a.avatar);
      try { if (statSync(arq).size > 512 * 1024) return json(res, 413, { erro: "avatar maior que 512 KB" }); } catch { return json(res, 404, { erro: "avatar não encontrado" }); }
      const ext = a.avatar.split(".").pop()!.toLowerCase();
      const tipo = ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", svg: "image/svg+xml" } as Record<string, string>)[ext];
      res.writeHead(200, { "content-type": tipo, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "cache-control": "private, max-age=300" });
      res.end(readFileSync(arq)); return;
    }

    if (caminho === "/agentes" && req.method === "GET") {
      return json(res, 200, {
        agentes: agentes().map(({ sistema, ...a }) => ({ ...a, subagentes: a.subagentes ? Object.keys(a.subagentes) : [] })),
        // Motor sem configuração (ex.: próprio sem modelo) não aparece: despachar nele só falharia.
        motores: Object.values(MOTORES).filter((m) => m.configurado?.() ?? true).map((m) => {
          const modelos = Object.fromEntries(Object.entries((atlasConfig.motores as any)[m.id]?.perfis ?? {}).filter(([, v]) => v));
          return { id: m.id, nome: m.nome, capacidades: m.capacidades, perfis: Object.keys(modelos), modelos };
        }),
        motor_padrao: atlasConfig.motores.padrao,
      });
    }

    // Anexo: corpo binário cru (nome no cabeçalho x-nome). O pedido da missão leva só os ids.
    if (caminho === "/anexos" && req.method === "POST") {
      const partes: Buffer[] = [];
      let total = 0;
      for await (const ch of req) {
        total += (ch as Buffer).length;
        if (total > MAX_BYTES) return json(res, 413, { erro: "arquivo grande demais (o limite é 20 MB)" });
        partes.push(ch as Buffer);
      }
      const nome = decodeURIComponent(String(req.headers["x-nome"] ?? "arquivo"));
      try { return json(res, 201, await receberAnexo(nome, Buffer.concat(partes))); }
      catch (e: any) {
        if (e instanceof AnexoInvalido) return json(res, 400, { erro: e.message });
        return json(res, 500, { erro: `não consegui preparar o anexo: ${String(e.stderr || e.message).slice(0, 200)}` });
      }
    }

    if (caminho === "/missoes" && req.method === "GET") {
      return json(res, 200, await q(
        `SELECT m.id, m.criada_em, m.iniciada_em, m.terminada_em, m.estado, m.titulo, m.agente, m.motor, m.modelo,
                m.autonomia, m.origem, m.custo_usd, m.turnos, m.sessao, m.erro, m.contexto_tipo, m.contexto_ref, m.entrega, m.fase, m.esforco, m.pasta_trabalho, m.ramo,
                (SELECT count(*)::int FROM atlas.aprovacoes a WHERE a.missao_id=m.id AND a.estado='pendente') AS pendentes
           FROM atlas.missoes m ORDER BY m.id DESC LIMIT 100`));
    }
    if (caminho === "/missoes" && req.method === "POST") {
      const b = await corpo(req);
      const pedido = String(b.pedido ?? "").trim();
      if (!pedido) return json(res, 400, { erro: "escreva o pedido da missão" });
      try {
        const id = await criarMissao({
          pedido: pedido.slice(0, 8000), titulo: b.titulo, agente: String(b.agente ?? "atlas"), motor: b.motor,
          autonomia: b.autonomia, contexto_tipo: b.contexto_tipo ?? null, contexto_ref: b.contexto_ref ?? null,
          origem: /^[a-z-]{2,20}$/.test(String(b.origem ?? "")) ? String(b.origem) : undefined,
          teto_usd: b.teto_usd ? Number(b.teto_usd) : undefined,
          anexos: Array.isArray(b.anexos) ? b.anexos.map(String) : [],
          perfil: b.perfil ?? null, esforco: b.esforco ?? null,
        });
        return json(res, 201, { id });
      } catch (e) {
        if (e instanceof MissaoDuplicada) return json(res, 409, { erro: e.message, id: e.id });
        if (e instanceof AnexoInvalido) return json(res, 400, { erro: e.message });
        if (/não está configurado|não existe|inválido|não tem modelo/.test(String((e as Error)?.message))) return json(res, 400, { erro: (e as Error).message });
        throw e;
      }
    }

    // Planejar primeiro: o operador aprova, devolve ou recusa o plano (só pela tela; agente não chama).
    const mp = caminho.match(/^\/missoes\/(\d+)\/plano$/);
    if (mp && req.method === "POST") {
      const b = await corpo(req);
      if (!["aprovar", "refazer", "recusar"].includes(b.decisao)) return json(res, 400, { erro: "decisao deve ser aprovar, refazer ou recusar" });
      const r = await decidirPlano(Number(mp[1]), b.decisao, b.texto ? String(b.texto) : null);
      return json(res, r.ok ? 202 : 409, r.ok ? { ok: true } : { erro: r.erro });
    }

    // Assumir a sessão da missão onde o operador configurou (Herdr, terminal, tmux...).
    const mh = caminho.match(/^\/missoes\/(\d+)\/assumir$/);
    if (mh && req.method === "POST") {
      const [m] = await q<any>(`SELECT id, motor, sessao, contexto_ref, pasta_trabalho FROM atlas.missoes WHERE id=$1`, [Number(mh[1])]);
      const motor = m ? MOTORES[m.motor] : undefined;
      if (!m?.sessao || !motor?.comandoTerminal) return json(res, 409, { erro: "esta missão não tem sessão para retomar" });
      if (estaAtiva(m.id)) return json(res, 409, { erro: "a missão ainda está rodando aqui; espere terminar ou interrompa antes de assumir" });
      try {
        // A sessão de uma missão na cópia de trabalho vive na cópia (o Claude Code guarda a sessão por pasta).
        const { cwdDaMissao } = await import("./trabalho.ts");
        const naCopia = cwdDaMissao(pastaDaTripulacao(), m.pasta_trabalho) ?? undefined;
        const r = await assumir({
          cmd: cmdComPacote(motor.comandoTerminal(m.sessao, naCopia), INSTANCIA?.id), cwd: naCopia ?? motor.herdr?.cwd ?? config.root, sessao: m.sessao,
          titulo: `missão ${m.id}${m.contexto_ref ? ` · ${m.contexto_ref}` : ""}`,
          argv: argvComPacote(motor.herdr ? [motor.herdr.kind, ...motor.herdr.args(m.sessao)] : ["bash", "-lc", cmdComPacote(motor.comandoTerminal(m.sessao), INSTANCIA?.id)], motor.herdr ? INSTANCIA?.id : null),
        });
        return json(res, 200, { ok: true, ...r });
      } catch (e: any) {
        return json(res, 502, { erro: `não consegui abrir: ${String(e.stderr || e.message).trim().slice(0, 300)}` });
      }
    }

    const mo = caminho.match(/^\/missoes\/(\d+)\/modo$/);
    if (mo && req.method === "POST") {
      try { return json(res, 200, await mudarModo(Number(mo[1]), String((await corpo(req))?.autonomia ?? ""))); }
      catch (e: any) { return json(res, 400, { erro: e.message }); }
    }
    const mm = caminho.match(/^\/missoes\/(\d+)(?:\/(intervir|interromper))?$/);
    if (mm) {
      const id = Number(mm[1]);
      if (!mm[2] && req.method === "GET") {
        const [m] = await q<any>(`SELECT * FROM atlas.missoes WHERE id=$1`, [id]);
        if (!m) return json(res, 404, { erro: "missão não existe" });
        const eventos = await q(`SELECT id, em, tipo, agente, dados, conta FROM atlas.eventos WHERE missao_id=$1 ORDER BY id`, [id]);
        const aprovacoes = await q(`SELECT * FROM atlas.aprovacoes WHERE missao_id=$1 ORDER BY id`, [id]);
        const anexos = await q(`SELECT id, nome, categoria, resumo, fase, bytes FROM atlas.anexos WHERE missao_id=$1 ORDER BY criado_em`, [id]);
        const execucoes = await q(`SELECT em, ferramenta, entrega, alvo, chamadas, ok, mensagem, url FROM atlas.execucoes WHERE missao_id=$1 ORDER BY em`, [id]);
        const mensageiro = await (await import("./mensageiro-banco.ts")).listarEnviados(q, id);
        const motor = MOTORES[m.motor];
        return json(res, 200, {
          ...m, eventos, aprovacoes, anexos, execucoes, mensageiro, ativa: estaAtiva(id), capacidades: motor?.capacidades,
          terminal: m.sessao && motor?.comandoTerminal ? cmdComPacote(motor.comandoTerminal(m.sessao, (await import("./trabalho.ts")).cwdDaMissao(pastaDaTripulacao(), m.pasta_trabalho) ?? undefined), INSTANCIA?.id) : null,
          assumir: m.sessao && motor?.comandoTerminal ? { modo: configAssumir().modo, rotulo: rotuloDoModo() } : null,
        });
      }
      if (mm[2] === "intervir" && req.method === "POST") {
        const b = await corpo(req);
        const anexos: string[] = Array.isArray(b.anexos) ? b.anexos.map(String) : [];
        let texto = String(b.texto ?? "").trim().slice(0, 8000);
        if (!texto && anexos.length) texto = "Veja os anexos.";
        if (!texto) return json(res, 400, { erro: "mensagem vazia" });
        let feito = false;
        try {
          await conferirAnexos(anexos);
          feito = (await intervir(id, texto, anexos)) || (await continuar(id, texto, anexos));
        } catch (e) { if (e instanceof AnexoInvalido) return json(res, 400, { erro: e.message }); throw e; }
        return json(res, feito ? 202 : 409, feito ? { ok: true } : { erro: "a missão não está rodando e este motor não permite continuar" });
      }
      if (mm[2] === "interromper" && req.method === "POST") {
        return json(res, (await interromper(id)) ? 202 : 409, { ok: true });
      }
    }

    if (caminho === "/aprovacoes" && req.method === "GET") {
      return json(res, 200, await q(
        `SELECT a.*, m.titulo AS missao_titulo, m.agente FROM atlas.aprovacoes a LEFT JOIN atlas.missoes m ON m.id=a.missao_id
          WHERE a.estado='pendente' ORDER BY a.pedida_em`));
    }
    const ma = caminho.match(/^\/aprovacoes\/(\d+)$/);
    if (ma && req.method === "POST") {
      const b = await corpo(req);
      const estado = b.decisao === "aprovar" || b.decisao === "sempre" ? "aprovada" : b.decisao === "negar" ? "negada" : null;
      if (!estado) return json(res, 400, { erro: "decisao deve ser aprovar, sempre ou negar" });
      const [cat] = await q<any>(`SELECT categoria FROM atlas.aprovacoes WHERE id=$1`, [Number(ma[1])]);
      const recusada = decisaoRecusada(cat?.categoria, b.decisao, b.observacao);
      if (recusada) return json(res, 400, { erro: recusada });
      // Mensageiro: what the person set on the card (agent and mode; the edited reply) is checked, and saved in the same
      // statement as the decision (two people deciding at once never mix their choices). A denial reason goes to the
      // other package, so it is checked for secrets too.
      let extra: Record<string, unknown> = {};
      if (String(cat?.categoria).startsWith("mensageiro-")) {
        if (estado === "aprovada") {
          const e = await (await import("./mensageiro-banco.ts")).escolherNoCartao(q, Number(ma[1]), { agente: b.agente, modo: b.modo, texto: b.texto }, agentes());
          if (e.erro) return json(res, 400, { erro: e.erro });
          extra = e.extra ?? {};
        } else if (b.observacao) {
          const s = (await import("./segredos.ts")).pareceSegredo(String(b.observacao));
          if (s) return json(res, 400, { erro: `o motivo vai ao outro pacote e parece conter um segredo (${s})` });
        }
      }
      const [a] = await q<any>(
        `UPDATE atlas.aprovacoes SET estado=$2, decidida_em=now(), observacao=$3, conta=$4, sempre=$5, pedido = CASE WHEN $6::jsonb = '{}'::jsonb THEN pedido ELSE COALESCE(pedido, '{}'::jsonb) || $6::jsonb END
          WHERE id=$1 AND estado='pendente' AND ferramenta <> 'plano' RETURNING missao_id, categoria`,
        [Number(ma[1]), estado, b.observacao ? String(b.observacao).slice(0, 500) : null, contaAtual(), b.decisao === "sempre", JSON.stringify(extra)]);
      if (!a) return json(res, 409, { erro: "pedido já decidido, expirado, ou é um plano (aprove o plano na tela da missão)" });
      // O pedido do harness registra a própria decisão (permissao.ts); aqui só os do portão do Atlas.
      if (a.missao_id && a.categoria !== "harness") await registrarEvento(q, a.missao_id, "aprovacao", { id: Number(ma[1]), estado, observacao: b.observacao ?? null }, "operador");
      // Pedido do terminal: aprovado, o próprio core abre a missão ou entrega a mensagem.
      if (a.categoria === CATEGORIA_PEDIDO) void (await import("./pedidos-banco.ts")).concluirPedido(q, depsConcluir, Number(ma[1])).catch((e) => console.error(`pedido do terminal: ${e.message}`));
      if (String(a.categoria).startsWith("mensageiro-") && a.categoria !== "mensageiro-ida") {
        const mb = await import("./mensageiro-banco.ts"), id = Number(ma[1]);
        const fazer = a.categoria === "mensageiro-pedido" ? mb.concluirPedido(q, depsMensageiro, id) : a.categoria === "mensageiro-resposta" ? mb.concluirResposta(q, id) : mb.concluirContinuar(q, depsMensageiro, id);
        void fazer.catch((e) => console.error(`mensageiro: ${e.message}`));
      }
      return json(res, 200, { ok: true });
    }

    if (caminho === "/estacoes" && req.method === "GET") return json(res, 200, await estadoDasEstacoes());
    const me = caminho.match(/^\/estacoes\/([a-z]+)\/(disparar|pausar|retomar|log)$/);
    if (me) {
      if (me[2] === "log" && req.method === "GET") return json(res, 200, { log: await logDaEstacao(me[1]) });
      if (req.method === "POST") return json(res, 200, { mensagem: await controlar(me[1], me[2] as any) });
    }

    if (caminho === "/transmissao" && req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
      res.write(": conectado\n\n");
      const o: Ouvinte = { res, missao: url.searchParams.get("missao") ? Number(url.searchParams.get("missao")) : null };
      ouvintes.add(o);
      const pulso = setInterval(() => res.write(": pulso\n\n"), 20000);
      req.on("close", () => { clearInterval(pulso); ouvintes.delete(o); });
      return;
    }

    for (const r of rotasDosPacotes) {
      if (r.metodo !== req.method) continue;
      const m = caminho.match(r.re);
      if (!m) continue;
      const params = Object.fromEntries(r.nomes.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
      const resposta = await r.f(url, req.method === "POST" ? await corpo(req) : null, params);
      return json(res, resposta.status, resposta.corpo);
    }
    json(res, 404, { erro: "rota não existe" });
  } catch (e) {
    if (!res.headersSent) json(res, 500, { erro: e instanceof Error ? e.message : String(e) });
    else res.end();
  }
}

// Alertas do Grafana do pacote (alertas: no .atlas/pacote.yaml): leitura a cada 5 minutos.
{
  const { lerMapaAlertas } = await import("./alertas/mapa.ts");
  const { pastaDaMissao } = await import("./motores/ambiente.ts");
  let mapa = null;
  try { mapa = lerMapaAlertas(pastaDaMissao()); } catch (e: any) { console.error(`alertas: ${e.message}`); }
  if (mapa) { const { vigiarAlertas } = await import("./alertas/ler.ts"); vigiarAlertas(mapa, (sql, p) => q(sql, p as any[])); }
}

// Rede de segurança: uma promessa rejeitada sem tratamento (de uma missão, de um vigia) vai para o log e
// não derruba o core, que serve todas as telas e as outras missões.
process.on("unhandledRejection", (e: any) => console.error(`erro sem tratamento (o core segue no ar): ${e?.stack ?? e}`));
server.listen(PORTA, config.core.host, () => console.log(`atlas-core em http://${config.core.host}:${PORTA}`));
void processarFila();
encerrarNosSinais(server, () => pool.end());
