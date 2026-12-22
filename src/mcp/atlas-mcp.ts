#!/usr/bin/env node
/**
 * atlas-mcp: servidor MCP (stdio) com as ferramentas do Atlas, para QUALQUER motor
 * de agente (Claude Agent SDK, motor próprio multi-provedor, Codex...).
 *
 * - Ferramentas de leitura: as do núcleo (inventário, findings) e as dos pacotes
 *   (ex.: Prometheus, histórico, notas, runbooks, Jira leitura).
 * - Ferramentas de ação: `ssh_comando` e `acao_catalogo`. São o ÚNICO caminho para
 *   mudar ou tocar o ambiente, e passam pelo portão (src/core/portao.ts) antes de
 *   executar. É isso que torna a segurança independente do motor.
 *
 * O motor que inicia este processo passa ATLAS_MISSAO_ID: os pedidos de aprovação e
 * os eventos ficam ligados à missão, e a missão vai para "aguardando você".
 */
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { tool, createSdkMcpServer } from "@anthropic-ai/claude-agent-sdk";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { q } from "../db/client.ts";
import { decidirPortao, aguardarDecisao, definirClassificador } from "../core/portao.ts";
import { podeEscrever, normalizarAutonomia, decidirAutomatico } from "../core/autonomia.ts";
import { lerConfiguracao } from "../core/configuracao.ts";
import { registrarEvento } from "../core/eventos.ts";
import { atlasConfig } from "../core/configuracao.ts";
import { doPacote } from "../core/pacote.ts";
import { classeDe } from "../inventory/classify.ts";
import { carregarCatalogos, decidir } from "../executor/catalogo.ts";
import { ssh, executarReal, SshTempoEsgotado } from "../executor/main.ts";
import { ferramentasDeLeitura } from "./ferramentas-nucleo.ts";

definirClassificador(doPacote.classificar);
const OP = atlasConfig.operador;

const MISSAO = Number(process.env.ATLAS_MISSAO_ID) || null;
const ok = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const erro = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

async function evento(tipo: "aprovacao" | "estado", dados: Record<string, unknown>) {
  if (MISSAO) await registrarEvento(q, MISSAO, tipo, dados, "atlas-mcp");
}

/** Pede ao operador e espera. A missão fica "aguardando você" enquanto isso. */
async function pedirAoOperador({ pedido, ...p }: { ferramenta: string; resumo: string; comando?: string; host?: string; classe?: string; categoria?: string; pedido?: object }) {
  if (MISSAO) await q(`UPDATE atlas.missoes SET estado='aguardando' WHERE id=$1 AND estado='rodando'`, [MISSAO]);
  const r = await aguardarDecisao(q, { missaoId: MISSAO, ...p, pedido },
    (id) => void evento("aprovacao", { id, estado: "pendente", ...p }));
  await evento("aprovacao", { id: r.id, estado: r.aprovada ? "aprovada" : "negada", observacao: r.observacao, resumo: p.resumo });
  if (MISSAO) await q(`UPDATE atlas.missoes SET estado='rodando' WHERE id=$1 AND estado='aguardando'`, [MISSAO]);
  return r;
}

/** Autonomia e contexto da missão, lidos do banco (a fonte da verdade, não o agente). */
async function missaoAtual(): Promise<{ autonomia: string; fase: string | null; contexto_tipo: string | null; contexto_ref: string | null } | null> {
  if (!MISSAO) return null;
  const [m] = await q<any>(`SELECT autonomia, fase, contexto_tipo, contexto_ref FROM atlas.missoes WHERE id=$1`, [MISSAO]);
  return m ?? null;
}
const MSG_LEITURA = `Nesta missão (ou nesta fase) nada pode mudar o ambiente: autonomia "só ler e propor" ou fase de plano. Monte o plano com os passos e as chamadas exatas; ${OP} aprova o plano ou inicia a execução.`;
const podeEscreverAgora = (m: Awaited<ReturnType<typeof missaoAtual>>) => podeEscrever(m?.autonomia ?? "leitura", m?.fase ?? null);

/** Aprovação automática (autonomia auto-nao-prod + Configuração ligada + regra): registra como aprovada e não pergunta. */
async function aprovarSozinho(p: { ferramenta: string; resumo: string; comando?: string; host?: string; classe?: string; categoria?: string },
  pedido: { classeHost: string; noInventario: boolean; comando?: string; catalogo?: boolean; primeiroAcessoLeitura?: boolean }): Promise<boolean> {
  const m = await missaoAtual();
  if (normalizarAutonomia(m?.autonomia) !== "auto-nao-prod") return false;
  const d = decidirAutomatico(pedido, lerConfiguracao().portao.automatico);
  if (!d.ok) return false;
  const [a] = await q<any>(
    `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, comando, host, classe, categoria, estado, decidida_em, observacao)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'aprovada',now(),$8) RETURNING id`,
    [MISSAO, p.ferramenta, p.resumo, p.comando ?? null, p.host ?? null, p.classe ?? null, p.categoria ?? null, `automática: ${d.regra}`]);
  await evento("aprovacao", { id: a.id, estado: "aprovada", automatica: true, regra: d.regra, resumo: p.resumo });
  return true;
}

async function hostsAprovados(): Promise<string[]> {
  if (!MISSAO) return [];
  const rows = await q<any>(
    `SELECT DISTINCT host FROM atlas.aprovacoes WHERE missao_id=$1 AND estado='aprovada' AND host IS NOT NULL`, [MISSAO]);
  return rows.map((r) => r.host);
}

const acoes = [
  tool("ssh_comando",
    `Roda UM comando num host por SSH, passando pelo portão do Atlas. Primeiro acesso a cada host na missão pede autorização de ${OP}; comando que muda o ambiente pede sempre; comandos proibidos (destrutivos, escrita em host protegido etc.) são negados. Prefira as ferramentas de leitura antes de ir ao host.`,
    {
      host: z.string().describe("hostname do inventário"),
      comando: z.string().describe("comando exato a rodar no host"),
      motivo: z.string().describe(`por que este comando é necessário, em uma frase (${OP} lê isto)`),
      tempo_limite_s: z.number().int().min(10).max(600).optional().describe("tempo máximo do comando em segundos (padrão 120, até 600). Para leituras pesadas como du num disco grande, peça mais ou restrinja o comando (du -x --max-depth=1, timeout)."),
    },
    async ({ host, comando, motivo, tempo_limite_s }) => {
      const h = host.trim().toUpperCase();
      const [inv] = await q<any>(`SELECT classe, protegido FROM atlas.hosts WHERE hostname=$1 AND ativo`, [h]);
      const classe = inv ? classeDe(inv) : "prod";
      const d = decidirPortao({ host: h, comando, classeHost: inv ? classe : "desconhecido", hostsAprovados: await hostsAprovados() });
      const mudaAmbiente = d.categoria !== "ssh-readonly" && d.categoria !== "ssh-autorizar-host";
      if (d.decisao !== "negar" && mudaAmbiente && !podeEscreverAgora(await missaoAtual())) {
        await evento("aprovacao", { estado: "negada-pelo-portao", host: h, comando, resumo: "missão só de leitura" });
        return erro(MSG_LEITURA);
      }
      if (d.decisao === "negar") {
        await evento("aprovacao", { estado: "negada-pelo-portao", host: h, comando, resumo: d.motivo });
        return erro(`Negado pelo portão: ${d.motivo}. Não tente contornar; proponha outro caminho.`);
      }
      if (d.decisao === "pedir") {
        const pedidoP = { ferramenta: "ssh_comando", resumo: `${motivo} (${d.motivo})`, comando, host: h, classe: inv ? classe : "fora do inventário", categoria: d.categoria };
        const auto = await aprovarSozinho(pedidoP, {
          classeHost: inv ? (inv.protegido ? "protegido" : classe) : "desconhecido", noInventario: !!inv,
          comando, primeiroAcessoLeitura: d.categoria === "ssh-autorizar-host",
        });
        if (!auto) {
          const r = await pedirAoOperador(pedidoP);
          if (!r.aprovada) return erro(`${OP} não aprovou${r.observacao ? `: ${r.observacao}` : ""}. Siga sem este comando.`);
        }
      }
      // Comando que muda o ambiente e foi aprovado entra na entrega da missão (atlas.execucoes).
      const registrar = async (okExec: boolean, mensagem: string) => {
        if (!mudaAmbiente || d.decisao !== "pedir") return;
        await q(`INSERT INTO atlas.execucoes (missao_id, ferramenta, entrega, alvo, chamadas, ok, mensagem) VALUES ($1,'ssh_comando',$2,$3,$4,$5,$6)`,
          [MISSAO, `comando no ${h}`, h, [comando], okExec, mensagem.slice(0, 500)]).catch(() => {});
      };
      try {
        const saida = await ssh(h, comando, (tempo_limite_s ?? 120) * 1000);
        await registrar(true, `${comando}: ${saida.split("\n").slice(-2).join(" ").slice(0, 300)}`);
        return ok(saida);
      } catch (e: any) {
        await registrar(false, `${comando}: ${e.message}`);
        if (e instanceof SshTempoEsgotado) return erro(`Tempo esgotado: ${e.message}. Restrinja o comando ou peça tempo_limite_s maior (até 600).`);
        return erro(`O comando falhou no host: ${String(e.message).slice(0, 1500)}`);
      }
    }),

  tool("acao_catalogo",
    `Executa uma ação do catálogo fechado do Atlas (fora de produção) para um finding aberto, depois que ${OP} aprova. Ações: ${carregarCatalogos(doPacote.acoes).map((a) => a.id).join(", ") || "nenhuma (sem pacote)"}. Produção, host protegido e host fora do inventário são recusados pelas travas do catálogo.`,
    { acao: z.string(), finding_id: z.number().int() },
    async ({ acao, finding_id }) => {
      const cat = carregarCatalogos(doPacote.acoes);
      const a = cat.find((x) => x.id === acao);
      if (!a) return erro(`ação ${acao} não existe no catálogo`);
      const [f] = await q<any>(
        `SELECT id, fingerprint, source, familia, hostname, cluster, evidencia, first_seen FROM atlas.findings WHERE id=$1 AND status='aberto'`, [finding_id]);
      if (!f) return erro(`finding ${finding_id} não está aberto`);
      const inv = new Map((await q<any>(`SELECT hostname, classe, protegido, cluster FROM atlas.hosts WHERE ativo`)).map((h) => [h.hostname, h]));
      const d = decidir(a, f, inv);
      if (!d) return erro("esta ação não se aplica a este finding");
      if (!d.ok) return erro(`Recusado pelas travas do catálogo: ${d.motivo}`);
      if (!podeEscreverAgora(await missaoAtual())) return erro(MSG_LEITURA);
      const pedidoC = { ferramenta: "acao_catalogo", resumo: `${a.descricao} Onde: ${d.plano.host ?? d.plano.cluster}.`,
        comando: d.plano.comandos.comando, host: d.plano.host ?? undefined, classe: "nao-prod", categoria: `catalogo:${a.id}` };
      const automatica = await aprovarSozinho(pedidoC, { classeHost: "nao-prod", noInventario: true, catalogo: true });
      const r = automatica ? { aprovada: true, observacao: null, id: null as any } : await pedirAoOperador(pedidoC);
      if (!r.aprovada) return erro(`${OP} não aprovou${r.observacao ? `: ${r.observacao}` : ""}.`);
      const x = await executarReal(d.plano);
      await q(
        `INSERT INTO atlas.acoes (finding_id, acao, modo, status, motivo, host, cluster, alvo_ref, titulo, comandos, antes, depois)
         VALUES ($1,$2,'real',$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [f.id, a.id, x.status, x.motivo ?? `aprovado por ${OP} na missão ${MISSAO}`, x.host, f.cluster,
         d.plano.params.servico ?? d.plano.params.mount ?? null, a.descricao, d.plano.comandos, x.antes ?? null, x.depois ?? null]);
      await q(`INSERT INTO atlas.execucoes (missao_id, aprovacao_id, ferramenta, entrega, alvo, chamadas, ok, mensagem) VALUES ($1,$2,'acao_catalogo',$3,$4,$5,$6,$7)`,
        [MISSAO, r.id, a.descricao.split(/[,.]/)[0], x.host ?? f.cluster ?? "-", [d.plano.comandos.comando], x.status === "executada", x.motivo ?? "executada"]).catch(() => {});
      return x.status === "executada" ? ok(`Executado.\nAntes:\n${x.antes}\nDepois:\n${x.depois}`) : erro(`Falhou: ${x.motivo}`);
    }),
];

// Ações de escrita dos pacotes (GitLab, GitOps, Vault...): autonomia -> plano -> portão -> executa -> registra.
for (const a of await doPacote.acoesExternas()) {
  acoes.push(tool(a.nome,
    `${a.descricao} Passa pelo portão: ${OP} vê o plano com as chamadas exatas e aprova antes de qualquer escrita. Em missão só de leitura, é recusada.`,
    a.schema,
    async (entrada: any) => {
      const m = await missaoAtual();
      if (!podeEscreverAgora(m)) return erro(MSG_LEITURA);
      const ctx = { missaoId: MISSAO, contextoTipo: m?.contexto_tipo ?? null, contextoRef: m?.contexto_ref ?? null };
      let plano;
      try { plano = await a.planejar(entrada, ctx); }
      catch (e: any) { return erro(`Não deu para planejar: ${e.message}`); }
      if (plano.jaFeito) return ok(`Nada a fazer: ${plano.jaFeito}`);
      const r = await pedirAoOperador({
        ferramenta: a.nome, resumo: `${plano.resumo} · ${plano.alvo}`, comando: plano.chamadas.join("\n"), categoria: plano.categoria,
      });
      if (!r.aprovada) return erro(`${OP} não aprovou${r.observacao ? `: ${r.observacao}` : ""}. Siga sem este passo ou proponha outro.`);
      let res;
      try { res = await a.executar(plano, ctx); }
      catch (e: any) { res = { ok: false, mensagem: String(e.message ?? e).slice(0, 800) }; }
      await q(
        `INSERT INTO atlas.execucoes (missao_id, aprovacao_id, ferramenta, entrega, alvo, chamadas, ok, mensagem, url)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [MISSAO, r.id, a.nome, a.entrega, plano.alvo, plano.chamadas, res.ok, res.mensagem, res.url ?? null]);
      return res.ok ? ok(`${res.mensagem}${res.url ? `\n${res.url}` : ""}${res.itens?.length ? `\n${res.itens.join("\n")}` : ""}`) : erro(`Falhou: ${res.mensagem}`);
    }));
}

// ---- Integrações da pasta do pacote (2C) ----------------------------------------------------------
// Os MCPs do .mcp.json da pasta, reexpostos: leitura passa, escrita pelo portão (sem classificação = escrita).
const { conectarIntegracoes, lerConfigIntegracoes } = await import("./integracoes.ts");
const { INSTANCIA, config } = await import("../config.ts");
const { pastaDaMissao, ambienteDaIA } = await import("../core/motores/ambiente.ts");
const PASTA = pastaDaMissao();
const integracoes = await conectarIntegracoes(PASTA).catch((e) => { console.error(`integrações fora: ${e.message}`); return []; });
const esquema = (sc: { properties?: Record<string, unknown>; required?: string[] }) =>
  Object.fromEntries(Object.keys(sc.properties ?? {}).map((k) => [k, (sc.required ?? []).includes(k) ? z.any() : z.any().optional()]));
async function registrarExecucao(aprovacao: number | null, ferramenta: string, entrega: string, alvo: string, chamadas: string[], ok_: boolean, mensagem: string) {
  await q(`INSERT INTO atlas.execucoes (missao_id, aprovacao_id, ferramenta, entrega, alvo, chamadas, ok, mensagem, url) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL)`,
    [MISSAO, aprovacao, ferramenta, entrega, alvo, chamadas, ok_, mensagem.slice(0, 800)]).catch(() => {});
}
for (const i of integracoes) {
  acoes.push(tool(i.nome.replace(/^mcp__atlas__/, ""),
    `${i.descricao} [${i.servidor}; ${i.tipo === "leitura" ? "leitura" : `escrita: ${OP} aprova antes`}]`,
    esquema(i.schema),
    async (entrada: any) => {
      if (i.tipo === "leitura") {
        const r = await i.chamar(entrada).catch((e) => ({ texto: String(e.message ?? e), erro: true }));
        return r.erro ? erro(r.texto) : ok(r.texto);
      }
      if (!podeEscreverAgora(await missaoAtual())) return erro(MSG_LEITURA);
      const comando = JSON.stringify(entrada ?? {}).slice(0, 4000);
      const r = await pedirAoOperador({ ferramenta: i.nome, resumo: `${i.servidor} · ${i.ferramenta}`, comando, categoria: "mcp-escrita" });
      if (!r.aprovada) return erro(`${OP} não aprovou${r.observacao ? `: ${r.observacao}` : ""}. Siga sem este passo ou proponha outro.`);
      const res = await i.chamar(entrada).catch((e) => ({ texto: String(e.message ?? e), erro: true }));
      await registrarExecucao(r.id, i.nome, `${i.servidor} · ${i.ferramenta}`, i.servidor, [comando], !res.erro, res.texto);
      return res.erro ? erro(`Falhou: ${res.texto}`) : ok(res.texto);
    }));
}

// propor_encaminhamento (núcleo, quando o pacote declara chamados.encaminhar): só grava a proposta;
// nada muda no sistema de chamados até o operador aprovar na tela Encaminhamentos.
{
  const { depsDoPacote } = await import("../core/chamados/deps.ts");
  const dEnc = await depsDoPacote().catch(() => null);
  if (dEnc?.mapa.encaminhar) {
    const { propor, lerTimes } = await import("../core/chamados/encaminhar.ts");
    const nomes = lerTimes(dEnc.mapa, dEnc.pasta).destinos.map((t) => t.nome).join(", ");
    acoes.push(tool("propor_encaminhamento",
      `Propõe encaminhar um chamado ao time dono da causa. NÃO mexe no sistema de chamados: fica pendente na tela Encaminhamentos até ${OP} aprovar. Só vale para chamado em nome de ${OP} e quando o dono não é o próprio time.`,
      {
        chave: z.string().describe("chave do chamado"),
        time: z.string().describe(`time de destino: ${nomes}`),
        motivo: z.string().describe("causa medida, com número e evidência resumida"),
        comentario: z.string().describe("texto curto para o chamado: 2 a 5 linhas, 1ª pessoa, sem travessão, sem títulos"),
      },
      async (a) => {
        try {
          const r = await propor(dEnc, { ...a, origem: `missão ${MISSAO} do Atlas` });
          return ok(`Encaminhamento ${r.id} proposto (${r.chave} para ${r.time}). Aguarda a aprovação de ${OP}; nada foi alterado no sistema de chamados.`);
        } catch (e: any) { return erro(`Não propus: ${e.message}`); }
      }));
  }
}

// Plano 6A: CLIs e arquivos da pasta são do harness (terminal e ferramentas nativas, com as permissões dele).

// Plano 7: no pacote Atlas (a sala de controle), as ferramentas de configuração do Imediato.
// Where this mission came from. A mission opened by the Mensageiro never asks on its own (issue #15, decision 2) and
// gets none of the Atlas package's configuration tools, which reach other packages.
const [{ origem: ORIGEM_DA_MISSAO = null } = {}] = MISSAO ? await q<any>(`SELECT origem FROM atlas.missoes WHERE id=$1`, [MISSAO]) : [];
if (INSTANCIA?.id === "atlas" && ORIGEM_DA_MISSAO !== "mensageiro") {
  const { acoesDaCasa } = await import("./ferramentas-casa.ts");
  const { homedir } = await import("node:os");
  const { execFile } = await import("node:child_process");
  const { CAMINHO_REGISTRO } = await import("../registro.ts");
  const { CATEGORIA_PEDIDO } = await import("../core/pedidos.ts");
  const { comConta } = await import("../core/conta-atual.ts");
  // Quem conversa: a conta do último evento com conta desta missão (a fala ou a decisão de uma pessoa).
  const contaDaConversa = async (): Promise<string | null> =>
    (MISSAO ? await q<any>(`SELECT conta FROM atlas.eventos WHERE missao_id=$1 AND conta IS NOT NULL ORDER BY id DESC LIMIT 1`, [MISSAO]) : [])[0]?.conta ?? null;
  const pelaEntrada = async (rota: string, corpo: object): Promise<{ status: number; corpo: any }> => {
    const { segredoDoPacote } = await import("../entrada/segredo.ts");
    try {
      const r = await fetch(`http://127.0.0.1:${Number(process.env.ATLAS_ENTRADA_PORTA || 8780)}${rota}`, { method: "POST", signal: AbortSignal.timeout(40_000),
        headers: { "content-type": "application/json", "x-atlas-entrada": segredoDoPacote("atlas", false) ?? "" }, body: JSON.stringify(corpo) });
      return { status: r.status, corpo: await r.json().catch(() => null) };
    } catch { return { status: 502, corpo: { erro: "a entrada do Atlas não respondeu", tentar: true } }; }
  };
  const casa = acoesDaCasa({
    missao: MISSAO ? {
      conferir: async (b) => {
        const conta = await contaDaConversa();
        return conta ? pelaEntrada("/entrada/interno/entregas/conferir", { conta, ...b }) : { status: 403, corpo: { erro: "não sei quem está conversando comigo (a missão não tem conta)" } };
      },
      aprovadaSemEntrega: async (p) => {
        const [a] = await q<any>(
          `SELECT a.id FROM atlas.aprovacoes a WHERE a.missao_id=$1 AND a.categoria=$2 AND a.estado='aprovada' AND a.conta IS NOT NULL
              AND a.decidida_em > now() - interval '29 minutes' AND (a.pedido - 'chave')=$3::jsonb
              AND NOT EXISTS (SELECT 1 FROM atlas.eventos e WHERE e.missao_id=a.missao_id AND e.tipo='pedido' AND e.dados->>'aprovacao'=a.id::text)
            ORDER BY a.id DESC LIMIT 1`, [MISSAO, CATEGORIA_PEDIDO, JSON.stringify(p)]);
        return a ? Number(a.id) : null;
      },
      confirmar: async (resumo, p) => {
        // O identificador do cartão vira a chave da missão no destino: não se repete nem se o pacote Atlas for reinstalado.
        const r = await pedirAoOperador({ ferramenta: "atlas_abrir_missao", resumo, comando: p.pedido, categoria: CATEGORIA_PEDIDO, classe: "local", pedido: { ...p, chave: randomUUID() } });
        return { aprovada: r.aprovada, observacao: r.observacao, id: Number(r.id) };
      },
      entregar: (aprovacao) => pelaEntrada("/entrada/interno/entregas", { aprovacao }),
      registrar: async (aprovacao, p, r) => {
        const [a] = await q<any>(`SELECT conta FROM atlas.aprovacoes WHERE id=$1`, [aprovacao]);
        const { pedido: _texto, ...resto } = p;   // o texto inteiro já está no cartão, nesta mesma trilha
        // Uma vez por aprovação, mesmo com duas chamadas ao mesmo tempo (índice único).
        await q(`INSERT INTO atlas.eventos (missao_id, tipo, agente, dados, conta) VALUES ($1, 'pedido', 'atlas-mcp', $2, $3)
                 ON CONFLICT (missao_id, (dados->>'aprovacao')) WHERE tipo='pedido' AND dados->>'sentido'='enviado' DO NOTHING`,
          [MISSAO, JSON.stringify({ sentido: "enviado", ...resto, missao: r.id, link: r.link, aprovacao }), a?.conta ?? null]);
      },
      esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)), agora: Date.now,
    } : undefined,
    home: homedir(), cfg: process.env.ATLAS_SEGREDOS_DIR || `${homedir()}/.config/atlas`, registro: CAMINHO_REGISTRO, raizAtlas: config.root, origem: config.entrada.origem,
    systemctl: (a) => new Promise((ok, falhou) => execFile("systemctl", ["--user", ...a], { timeout: 15000 }, (e, so) => e ? falhou(e) : ok(String(so)))),
    confirmar: async (resumo, detalhe) => {
      const r = await pedirAoOperador({ ferramenta: "configuracao", resumo, comando: detalhe, categoria: "configuracao", classe: "local" });
      const [a] = r.id ? await q<any>(`SELECT conta FROM atlas.aprovacoes WHERE id=$1`, [r.id]) : [];
      return { aprovada: r.aprovada, observacao: r.observacao, conta: a?.conta ?? null };
    },
    salvarPonte: async (conta, p, pacote) => {
      const { segredoDoPacote } = await import("../entrada/segredo.ts");
      const s = segredoDoPacote("atlas", false);
      const porta = Number(process.env.ATLAS_ENTRADA_PORTA || 8780);
      const r = await fetch(`http://127.0.0.1:${porta}/entrada/interno/preferencias`, { method: "POST", headers: { "content-type": "application/json", "x-atlas-entrada": s ?? "" }, body: JSON.stringify({ conta, ...p, ...(pacote ? { pacote } : {}) }) });
      if (!r.ok) throw new Error(`a entrada recusou (${r.status})`);
    },
    lerPonte: async (pacote) => {
      const conta = await contaDaConversa();
      if (!conta) return null;
      const { segredoDoPacote } = await import("../entrada/segredo.ts");
      const porta = Number(process.env.ATLAS_ENTRADA_PORTA || 8780);
      const qs = new URLSearchParams({ conta, ...(pacote ? { pacote } : {}) });
      const r = await fetch(`http://127.0.0.1:${porta}/entrada/interno/eu?${qs}`, { headers: { "x-atlas-entrada": segredoDoPacote("atlas", false) ?? "" } });
      if (!r.ok) throw new Error(`a entrada recusou (${r.status})`);
      return { conta, ...(await r.json()) };
    },
  });
  const rodar = (n: string) => async (a: any) => { try { return ok(await casa[n](a ?? {})); } catch (e: any) { return erro(`Não deu: ${e?.message ?? e}`); } };
  acoes.push(
    tool("atlas_pastas", "As pastas com projeto nesta máquina (git, CLAUDE.md, AGENTS.md, package.json...) e o que cada uma tem.", {}, rodar("atlas_pastas")),
    tool("atlas_ler_pasta", "O que o Atlas reconhece numa pasta e o pacote que sugere para ela.", { pasta: z.string().describe("caminho absoluto da pasta") }, rodar("atlas_ler_pasta")),
    tool("atlas_pacotes", "Os pacotes desta instalação, o estado da ativação e o endereço de cada um.", {}, rodar("atlas_pacotes")),
    tool("atlas_criar_pacote", `Cria e ativa um pacote para uma pasta. Pede a confirmação de ${OP} na interface do Atlas.`, { pasta: z.string().describe("caminho absoluto da pasta"), nome: z.string().optional().describe("nome do pacote (padrão: o da pasta)") }, rodar("atlas_criar_pacote")),
    tool("atlas_clonar_repositorio", `Clona um repositório git (GitHub, GitLab...) em ~/Projects/<nome>, com as credenciais de git da máquina. Pede a confirmação de ${OP}.`, { url: z.string().describe("https://… ou git@…:…") }, rodar("atlas_clonar_repositorio")),
    tool("atlas_montar_ponte", `Monta a tela inicial do Atlas de quem confirmar: o papel (devops, dev, techlead, arquiteto, gerente, outro) e/ou a lista de painéis em ordem. Sem pacote, é o papel geral (vale onde a pessoa não escolheu outro); com pacote, só naquele pacote; voltar_ao_geral com pacote tira a escolha do pacote. Pede a confirmação de ${OP}.`, {
      pacote: z.string().optional().describe("id do pacote (veja atlas_pacotes); sem ele, o papel geral"),
      voltar_ao_geral: z.boolean().optional().describe("com pacote: o pacote volta a seguir o papel geral"),
      papel: z.enum(["devops", "dev", "techlead", "arquiteto", "gerente", "outro"]).optional(),
      paineis: z.array(z.string()).optional().describe("ids em ordem: primeiros-passos, aguardando, iniciativas, missoes, transmissao, alertas, frota, astrometria, saude, esteira, comunicacoes, prs-revisar, prs-meus, ci, sprint"),
    }, rodar("atlas_montar_ponte")),
    tool("atlas_catalogo", "Os agentes prontos do catálogo (id, cargo, para que serve, modo máximo, papéis a que serve, se trabalha numa cópia de trabalho). Com papel, só os desse papel.", {
      papel: z.enum(["devops", "dev", "techlead", "arquiteto", "gerente", "outro"]).optional(),
    }, rodar("atlas_catalogo")),
    tool("atlas_integracoes", "As integrações de um pacote: o repositório e o gh/glab (instalado, login), o board, e os MCPs que os agentes dele recebem (com o estado e se estão desligados ali). Só leitura.", {
      pacote: z.string().describe("id do pacote (veja atlas_pacotes)"),
    }, rodar("atlas_integracoes")),
    tool("atlas_instalar_cli", `Instala o gh ou o glab para o usuário, pelo mise (sem sudo). Pede a confirmação de ${OP}. O login continua sendo da pessoa, no terminal.`, {
      cli: z.enum(["gh", "glab"]),
    }, rodar("atlas_instalar_cli")),
    tool("atlas_definir_board", `Define onde o projeto do pacote organiza o trabalho (board.tipo no pacote.yaml). Pede a confirmação de ${OP}.`, {
      pacote: z.string(), tipo: z.enum(["github", "gitlab", "jira", "linear", "nenhum"]),
    }, rodar("atlas_definir_board")),
    tool("atlas_desligar_mcp", `Desliga (ou religa) um MCP nas missões de um pacote: os agentes dele deixam de usar as ferramentas daquele servidor. O do Atlas não se desliga. Pede a confirmação de ${OP}.`, {
      pacote: z.string(), nome: z.string().describe("o nome do MCP como atlas_integracoes mostra"), desligado: z.boolean(),
    }, rodar("atlas_desligar_mcp")),
    tool("atlas_liberar_mcp", `Libera (ou tira) um MCP do Claude Code da pessoa (do usuário ou local) para as missões de um pacote. Por padrão as missões só recebem os MCPs da pasta do pacote. Conectores do claude.ai não dá para liberar. Pede a confirmação de ${OP}.`, {
      pacote: z.string(), nome: z.string(), liberado: z.boolean(),
    }, rodar("atlas_liberar_mcp")),
    tool("atlas_minha_ponte", `O papel de ${OP} (o geral e, com pacote, o daquele pacote), os painéis e a equipe de agentes do pacote. Só leitura.`, {
      pacote: z.string().optional().describe("id do pacote (veja atlas_pacotes)"),
    }, rodar("atlas_minha_ponte")),
    tool("atlas_montar_tripulacao", `Põe agentes do catálogo na equipe de agentes de um pacote. Pede a confirmação de ${OP}.`, { pacote: z.string().describe("id do pacote"), agentes: z.array(z.string()).describe("ids do catálogo") }, rodar("atlas_montar_tripulacao")),
    tool("atlas_abrir_missao", `Abre uma missão para um agente de um pacote, quando a pessoa pedir. ${OP} vê num cartão o pacote, o agente, o modo e o texto completo do pedido, e só abre se aprovar. Você recebe o número e o link; o andamento e o resultado ficam na tela daquele pacote, e você não os lê daqui.`, {
      pacote: z.string().describe("id do pacote (veja atlas_pacotes)"), agente: z.string().describe("id de um agente daquele pacote (veja atlas_minha_ponte com o pacote)"),
      pedido: z.string().describe("o pedido completo, como a pessoa escreveria: o agente só recebe este texto, sem esta conversa (até 8000 caracteres)"),
      modo: z.enum(["leitura", "plano", "propoe", "aceita-edicoes", "auto"]).optional().describe("padrão: propoe (pergunta antes de mudar). O modo máximo do agente continua valendo"),
    }, rodar("atlas_abrir_missao")),
    tool("atlas_criar_agente", `Cria um agente novo na equipe de agentes de um pacote. Pede a confirmação de ${OP}.`, {
      pacote: z.string(), id: z.string().describe("minúsculas e hífen, para a @menção"), nome: z.string(), cargo: z.string().optional(), descricao: z.string().optional(),
      cor: z.string().optional().describe("#rrggbb"), autonomia_max: z.enum(["leitura", "plano", "propoe", "aceita-edicoes", "auto", "livre"]).optional(), instrucoes: z.string().describe("como ele trabalha"),
    }, rodar("atlas_criar_agente")),
  );
}

// Mensageiro (issue #15): ask another package (card 1 here), list what was asked, or, in a mission it opened, answer.
if (MISSAO && INSTANCIA) {
  const { ferramentasDoMensageiro } = await import("./ferramentas-mensageiro.ts");
  const { CARTAO } = await import("../core/mensageiro.ts");
  const mb = await import("../core/mensageiro-banco.ts");
  const { lerRegistro } = await import("../registro.ts");
  const fm = ferramentasDoMensageiro({
    pacote: INSTANCIA.id, missao: MISSAO, origemDaMissao: ORIGEM_DA_MISSAO ?? "operador",
    podeEscrever: async () => podeEscreverAgora(await missaoAtual()),
    registro: () => { try { return lerRegistro(); } catch { return []; } },
    confirmar: async (resumo, pedido: any) => {
      const r = await pedirAoOperador({ ferramenta: "atlas_pedir_a_pacote", resumo, comando: pedido.texto, categoria: CARTAO.ida, classe: "local", pedido });
      const [a] = r.id ? await q<any>(`SELECT conta FROM atlas.aprovacoes WHERE id=$1`, [r.id]) : [];
      return { aprovada: r.aprovada, observacao: r.observacao, id: Number(r.id), conta: a?.conta ?? null };
    },
    registrarIda: (p) => mb.registrarIda(q, { ...p, missao: MISSAO }),
    chaveAnterior: async (id, destino) => (await q<any>(`SELECT chave FROM atlas.mensageiro_enviados WHERE id=$1 AND destino=$2 AND missao_id=$3`, [id, destino, MISSAO]))[0]?.chave ?? null,
    listar: () => mb.listarEnviados(q, MISSAO),
    responder: (texto) => mb.registrarRespostaDoAgente(q, MISSAO, texto),
  });
  const rodarM = (n: string) => async (a: any) => { try { return ok(await fm[n](a ?? {})); } catch (e: any) { return erro(`Não foi possível: ${e?.message ?? e}`); } };
  if (fm.atlas_pedir_a_pacote) acoes.push(
    tool("atlas_pedir_a_pacote", `Pede algo a outro pacote do Atlas, quando o que é preciso é de lá (um banco, um acesso, uma revisão). ${OP} aprova aqui num cartão com o texto completo; lá, uma pessoa decide se abre o pedido e confere a resposta, que volta a esta missão. Não espera a resposta. Nunca escreva um segredo no pedido.`, {
      pacote: z.string().describe("id do pacote de destino"), pedido: z.string().describe("o pedido completo, com o contexto que o outro lado precisa (até 8000 caracteres)"),
      motivo: z.string().optional().describe("por que este pacote precisa disso, em uma frase"), continua: z.number().int().optional().describe("o número de um pedido anterior desta missão ao mesmo pacote, para continuar a conversa"),
    }, rodarM("atlas_pedir_a_pacote")),
    tool("atlas_pedidos_a_pacotes", "Os pedidos que esta missão fez a outros pacotes, o estado de cada um, o motivo quando houver e a resposta que voltou.", {}, rodarM("atlas_pedidos_a_pacotes")));
  if (fm.atlas_responder_pedido) acoes.push(
    tool("atlas_responder_pedido", "Responde ao pedido que abriu esta missão, escrevendo para quem pediu. Uma pessoa deste pacote confere e pode editar antes de a resposta voltar. Nunca escreva uma senha, um token ou uma chave: diga onde a credencial está.", {
      feito: z.string().describe("o que foi feito"), precisa_fazer: z.array(z.string()).describe("o que eles precisam fazer, passo a passo"),
      como_conferir: z.string().describe("como eles conferem que deu certo"), limites: z.string().describe("o que ficou de fora ou não foi possível"),
    }, rodarM("atlas_responder_pedido")));
}

const servidor = createSdkMcpServer({ name: "atlas", version: "2.0.0", tools: [...await ferramentasDeLeitura(() => doPacote.ferramentas()), ...acoes] });
await (servidor as any).instance.connect(new StdioServerTransport());
