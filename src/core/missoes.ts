/**
 * Missões: fila → rodando → (aguardando você) → concluída | falhou | cancelada.
 *
 * Cada missão roda num motor (claude | proprio). Os eventos do motor viram
 * atlas.eventos (a transmissão). O portão vive no atlas-mcp, que move a missão
 * para "aguardando" enquanto espera o operador.
 */
import { contaAtual, semConta } from "./conta-atual.ts";
import { Rodadas } from "./rodadas.ts";
import { protegerRodada, guardarInterrompida } from "./missao-protegida.ts";
import { cmdComPacote } from "./assumir.ts";
import { modoDoHarness, aceitaEdicoes } from "./harness.ts";
import { pedirPermissaoAoOperador } from "./permissao.ts";
import { limitarAutonomia, tripulacaoDaPasta } from "./tripulacao.ts";
import { pastaDaMissao } from "./motores/ambiente.ts";
import { INSTANCIA } from "../config.ts";
import { q } from "../db/client.ts";
import { registrarEvento, type TipoEvento } from "./eventos.ts";
import { carregarAgentes, type Agente, type Perfil } from "./agentes.ts";
import { atlasConfig } from "./configuracao.ts";
import { doPacote } from "./pacote.ts";
import type { MotorDeAgente, Execucao } from "./motor.ts";
import { motorClaude } from "./motores/claude.ts";
import { motorProprio } from "./motores/proprio.ts";
import { montarContexto, type TipoContexto } from "../agentd/contexto.ts";
import { mapaParaMissao } from "./esteira/cadastro.ts";
import { sinalizar, falar, esquecerMissao } from "./atividade.ts";
import { calcularEntrega } from "./entrega.ts";
import { INSTRUCAO_PLANO, extrairPlano, mensagemPlanoAprovado, mensagemRefazerPlano, normalizarAutonomia, validarPerfil, validarEsforco } from "./autonomia.ts";
import { conferirAnexos, vincularAnexos, anexosProntos, listaDeAnexos, resumoDosAnexos } from "./anexos.ts";

export const MOTORES: Record<string, MotorDeAgente> = { claude: motorClaude, proprio: motorProprio };
const MAX_SIMULTANEAS = atlasConfig.missoes.simultaneas;

export function agentes(): Agente[] {
  // A tripulação da pasta do pacote (.atlas/agentes e os agentes do projeto em .claude/agents) vem primeiro;
  // depois os papéis do código do pacote.
  const daPasta = tripulacaoDaPasta(pastaDaMissao()).filter((m) => !m.oculto).map((m) => m.agente);
  return carregarAgentes({ agentes: daPasta, papeis: doPacote.papeis, times: doPacote.times, doutrina: doPacote.doutrina, operador: atlasConfig.operador });
}

/** Perfil -> modelo de cada motor, pelo atlas.config.yaml (motores.<id>.perfis). */
export function modeloPara(motor: string, perfil: Perfil): string {
  if (motor === "claude") return atlasConfig.motores.claude.perfis[perfil];
  const p = atlasConfig.motores.proprio.perfis;
  return p[perfil] ?? p.forte ?? "";
}

/** The agent of each run, once it opens; `rodadas` also covers the preparation before it. */
const ativas = new Map<number, Execucao>();
const rodadas = new Rodadas();
function encerrarRodada(id: number): void { ativas.delete(id); rodadas.encerrar(id); esquecerMissao(id); }

export interface NovaMissao {
  titulo?: string; pedido: string; agente: string; motor?: string; autonomia?: string;
  contexto_tipo?: string | null; contexto_ref?: string | null; origem?: string; teto_usd?: number;
  anexos?: string[];
  perfil?: string | null; esforco?: string | null;
  /** Pedido vindo de outro pacote (pedidos.ts): a mesma chave nunca abre duas missões. */
  pedido_chave?: string;
}

/** Já existe missão ativa sobre o mesmo item (ex.: o mesmo chamado): não abre outra. */
export class MissaoDuplicada extends Error {
  id: number;
  constructor(id: number) { super(`já existe a missão ${id} em andamento sobre isto`); this.id = id; }
}

/** A mission opened by the Mensageiro ended: card 3, the reply to the origin (once; continuing later sends no other). */
async function aoTerminarDoMensageiro(id: number, fim: { origem?: string; resultado?: string | null; erro?: string | null } | undefined): Promise<void> {
  if (fim?.origem !== "mensageiro") return;
  try { await (await import("./mensageiro-banco.ts")).aoTerminarMissao(q, id, { resultado: fim.resultado ?? null, erro: fim.erro ?? null }); }
  catch (e: any) { console.error(`mensageiro, missão ${id}: ${e.message}`); }
}

/** Pedidos do agente negados ou sem resposta: a entrega fica parcial. Mensagem do terminal negada não conta (não era do agente). */
export async function recusasDaMissao(id: number): Promise<number> {
  const [{ n }] = await q<any>(`SELECT count(*)::int AS n FROM atlas.aprovacoes WHERE missao_id=$1 AND estado IN ('negada','expirada') AND ferramenta <> 'terminal'`, [id]);
  return n;
}

export async function criarMissao(n: NovaMissao): Promise<number> {
  if (n.contexto_tipo && n.contexto_ref) {
    const [ativa] = await q<any>(
      `SELECT id FROM atlas.missoes WHERE contexto_tipo=$1 AND contexto_ref=$2 AND estado IN ('fila','rodando','aguardando') ORDER BY id DESC LIMIT 1`,
      [n.contexto_tipo, n.contexto_ref]);
    if (ativa) throw new MissaoDuplicada(Number(ativa.id));
  }
  const ag = agentes().find((a) => a.id === n.agente);
  if (!ag) throw new Error(`agente ${n.agente} não existe`);
  const motor = n.motor ?? atlasConfig.motores.padrao;
  if (!MOTORES[motor]) throw new Error(`motor ${motor} não existe`);
  if (MOTORES[motor].configurado && !MOTORES[motor].configurado!()) throw new Error(`o motor ${MOTORES[motor].nome} não está configurado nesta instalação (veja motores em atlas.config.yaml)`);
  await conferirAnexos(n.anexos ?? []);
  const perfil = validarPerfil(n.perfil) ?? ag.perfil;
  const esforco = validarEsforco(n.esforco);
  // O agente só restringe: a missão dele nunca passa do teto que ele declara.
  const autonomia = limitarAutonomia(normalizarAutonomia(n.autonomia), ag.autonomiaMax);
  const modelo = modeloPara(motor, perfil);
  if (!modelo) throw new Error(`o motor ${motor} não tem modelo para o perfil ${perfil}`);
  const [nova] = await q<any>(
    `INSERT INTO atlas.missoes (titulo, pedido, agente, motor, modelo, autonomia, contexto_tipo, contexto_ref, origem, teto_usd, fase, esforco, pedido_chave)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (pedido_chave) DO NOTHING RETURNING id`,
    [(n.titulo ?? n.pedido).slice(0, 140), n.pedido, ag.id, motor, modelo, autonomia,
     n.contexto_tipo ?? null, n.contexto_ref ?? null, n.origem ?? "operador", n.teto_usd ?? atlasConfig.missoes.teto_usd,
     autonomia === "plano" ? "plano" : null, esforco, n.pedido_chave ?? null]);
  if (!nova) {
    const [ja] = await q<any>(`SELECT id FROM atlas.missoes WHERE pedido_chave=$1`, [n.pedido_chave]);
    return Number(ja.id);
  }
  const { id } = nova;
  await vincularAnexos(n.anexos ?? [], Number(id), "pedido");
  await registrarEvento(q, id, "estado", { de: null, para: "fila" });
  void processarFila();
  return id;
}

async function mudarEstado(id: number, para: string, extra: Record<string, unknown> = {}) {
  const [m] = await q<any>(`SELECT estado FROM atlas.missoes WHERE id=$1`, [id]);
  const sets = Object.keys(extra).map((k, i) => `${k}=$${i + 3}`);
  await q(`UPDATE atlas.missoes SET estado=$2${sets.length ? ", " + sets.join(", ") : ""} WHERE id=$1`, [id, para, ...Object.values(extra)]);
  await registrarEvento(q, id, "estado", { de: m?.estado ?? null, para, ...(extra.erro ? { motivo: extra.erro } : {}) });
}

let processando = false;
/** A fila roda sem conta: a missão de Bruno não pode sair com a conta de Ana porque a de Ana liberou a vaga. */
export function processarFila(): Promise<void> { return semConta(processarFilaInterna); }
async function processarFilaInterna(): Promise<void> {
  if (processando) return;
  processando = true;
  try {
    while (rodadas.total < MAX_SIMULTANEAS) {
      const [m] = await q<any>(`SELECT * FROM atlas.missoes WHERE estado='fila' ORDER BY criada_em LIMIT 1`);
      if (!m) break;
      const id = Number(m.id);
      // Opened before the state changes: an interruption from here on finds the run.
      if (!rodadas.abrir(id)) break;
      try {
        // Only if it is still in the queue: it may have been interrupted since the read above.
        const [saiu] = await q<any>(`UPDATE atlas.missoes SET estado='rodando', iniciada_em=now() WHERE id=$1 AND estado='fila' RETURNING id`, [id]);
        if (!saiu) { rodadas.encerrar(id); continue; }
      } catch (e) { rodadas.encerrar(id); throw e; }
      // It already left the queue: failing to write the event must not leave it "rodando" with nothing running.
      await registrarEvento(q, id, "estado", { de: "fila", para: "rodando" }).catch((e) => console.error(`missão ${id}: ${e.message}`));
      void rodar(m, null);
    }
  } finally {
    processando = false;
  }
}

const nomeDoProvedor = (id: string) => doPacote.provedoresCI().find((d) => d.id === id)?.nome ?? id;

/** Roda uma rodada; o que lançar vira falha da missão (com o motivo), nunca a queda do core. */
function rodar(mBruto: any, retomar: { sessao: string; texto: string; anexos?: string[] } | null): Promise<void> {
  const id = Number(mBruto.id);
  rodadas.abrir(id);
  // Sem a conta de quem iniciou ou continuou: quem age daqui em diante é o agente.
  return semConta(() => protegerRodada(id, () => rodarInterno(mBruto, retomar), async (_id, motivo) => {
    const parada = rodadas.parada(id);
    encerrarRodada(id);
    // Interrupted while preparing, and the preparation failed: it stays interrupted.
    if (parada) { void processarFila(); return; }
    await registrarEvento(q, id, "erro", { mensagem: motivo }, "atlas");
    await mudarEstado(id, "falhou", { erro: motivo, terminada_em: new Date() });
    await aoTerminarDoMensageiro(id, { resultado: null, erro: motivo, origem: mBruto.origem });
    void processarFila();
  }));
}

async function rodarInterno(mBruto: any, retomar: { sessao: string; texto: string; anexos?: string[] } | null): Promise<void> {
  // bigint chega do pg como texto: o mapa de ativas usa número em todo lugar.
  const m = { ...mBruto, id: Number(mBruto.id) };
  const ag = agentes().find((a) => a.id === m.agente)!;
  const motor = MOTORES[m.motor];
  // Eventos em ordem: cada gravação espera a anterior.
  let cadeia: Promise<unknown> = Promise.resolve();
  const emitir = (tipo: TipoEvento, dados: Record<string, unknown>, agente: string | null = null) => {
    cadeia = cadeia.then(() => registrarEvento(q, m.id, tipo, dados, agente ?? ag.id)).catch(() => {});
  };
  let pedido = retomar?.texto ?? m.pedido;
  if (!retomar && m.contexto_tipo) {
    const ctx = await montarContexto(m.contexto_tipo as TipoContexto, m.contexto_ref);
    pedido = `${ctx.texto}\n\nMissão: ${m.pedido}`;
  }
  // Mapa dos repositórios com papel e das squads (estação Configuração): onde fica cada coisa.
  if (!retomar) { const mapa = await mapaParaMissao(nomeDoProvedor); if (mapa) pedido += `\n\n${mapa}`; }
  // Anexos: os do pedido (primeira rodada) ou os que vieram com a mensagem de continuar.
  const idsAnexos = retomar ? (retomar.anexos ?? [])
    : (await q<any>(`SELECT id FROM atlas.anexos WHERE missao_id=$1 AND fase='pedido' ORDER BY criado_em`, [m.id])).map((r) => String(r.id));
  const anexos = await anexosProntos(idsAnexos);
  if (idsAnexos.length) pedido += listaDeAnexos(await resumoDosAnexos(idsAnexos));
  if (!retomar && m.fase === "plano") pedido += INSTRUCAO_PLANO;
  // Agente que escreve código (trabalho: copia): roda na cópia de trabalho da missão, num branch próprio.
  const { copiaDaRodada, criarCopia, dirTrabalho } = await import("./trabalho.ts");
  const pastaRodada = await copiaDaRodada(m, ag, {
    criar: (o) => criarCopia(o), pasta: pastaDaMissao(), dir: dirTrabalho(INSTANCIA?.id ?? "local"),
    gravar: async (id, c) => { await q(`UPDATE atlas.missoes SET pasta_trabalho=$2, ramo=$3 WHERE id=$1`, [id, c.copia, c.ramo]); },
  });
  if (pastaRodada && !retomar) pedido += `\n\nVocê está na cópia de trabalho desta missão, no branch próprio dela. Faça os commits aqui, o push deste branch e abra o MR.`;
  // The person may have changed the mode, approved the plan or interrupted during the preparation: what counts is now.
  const [agora] = await q<any>(`SELECT autonomia, fase FROM atlas.missoes WHERE id=$1`, [m.id]);
  // From this check to ativas.set there is no await, so no interruption falls between them.
  if (rodadas.parada(m.id)) {
    await cadeia;
    encerrarRodada(m.id);
    void processarFila();
    return;
  }
  const exec = motor.iniciar({
    missaoId: m.id, pasta: pastaRodada, sistema: ag.sistema, pedido, modelo: m.modelo, ferramentasMcp: ag.ferramentasMcp,
    subagentes: ag.subagentes, tetoUsd: Number(m.teto_usd), maxTurnos: atlasConfig.missoes.max_turnos, retomarSessao: retomar?.sessao ?? null, emitir, anexos,
    esforco: m.esforco ?? null,
    modo: modoDoHarness(agora?.autonomia ?? m.autonomia, agora ? agora.fase : m.fase),
    podeAceitarEdicoes: limitarAutonomia("aceita-edicoes", ag.autonomiaMax) === "aceita-edicoes",
    // Gravada já na abertura: se o core cair ou a missão for interrompida, dá para continuar de onde parou.
    aoAbrirSessao: (sessao) => { void q(`UPDATE atlas.missoes SET sessao=$2 WHERE id=$1`, [m.id, sessao]).catch(() => {}); },
    pedirPermissao: async (p) => {
      const r = await pedirPermissaoAoOperador(q, m.id, ag.id, p, async (tipo, dados, agente) => { await registrarEvento(q, m.id, tipo, dados, agente); });
      // "Aceitar edições nesta missão": o modo da missão na tela acompanha, e vale se ela for continuada.
      if (r.decisao === "sempre" && aceitaEdicoes(p.sugestoes)) await q(`UPDATE atlas.missoes SET autonomia='aceita-edicoes' WHERE id=$1`, [m.id]);
      return r;
    },
    sinal: (fase, ferramenta, agente) => sinalizar(m.id, fase, ferramenta ?? null, agente ?? null),
    fala: (bloco, texto, agente) => { falar(m.id, agente ?? null, bloco, texto); },
  });
  ativas.set(m.id, exec);
  const r = await exec.terminado;
  if (rodadas.parada(m.id)) {
    await cadeia;
    await guardarInterrompida(q, m.id, r);
    // Só agora sai da lista: até aqui, um "continuar" abriria a mesma sessão duas vezes.
    encerrarRodada(m.id);
    void processarFila();
    return;
  }
  encerrarRodada(m.id);
  await cadeia;
  const [atual] = await q<any>(`SELECT estado, custo_usd, fase FROM atlas.missoes WHERE id=$1`, [m.id]);
  // Planejar primeiro: a fase de plano terminou bem -> aguarda o operador aprovar o plano (sem processo vivo).
  if (atual?.estado !== "cancelada" && r.ok && atual?.fase === "plano") {
    await mudarEstado(m.id, "aguardando", {
      resultado: r.texto || null, sessao: r.sessao, fase: "plano-pronto",
      custo_usd: Number(atual?.custo_usd ?? 0) + (r.custoUsd ?? 0), turnos: r.turnos,
    });
    const [ap] = await q<any>(
      `INSERT INTO atlas.aprovacoes (missao_id, ferramenta, resumo, categoria) VALUES ($1,'plano',$2,'plano') RETURNING id`,
      [m.id, extrairPlano(r.texto ?? "")]);
    await registrarEvento(q, m.id, "aprovacao", { id: ap.id, estado: "pendente", ferramenta: "plano", resumo: "plano pronto para a sua aprovação" }, "atlas");
    void processarFila();
    return;
  }
  if (atual?.estado !== "cancelada") {
    await mudarEstado(m.id, r.ok ? "concluida" : "falhou", {
      terminada_em: new Date(), resultado: r.texto || null, erro: r.erro ?? null, sessao: r.sessao,
      custo_usd: Number(atual?.custo_usd ?? 0) + (r.custoUsd ?? 0), turnos: r.turnos,
    });
    // O que a missão entregou (execução, parcial, diagnóstico), a partir do que passou pelo portão.
    try {
      const [est] = await q<any>(`SELECT estado FROM atlas.missoes WHERE id=$1`, [m.id]);
      const ex = await q<any>(`SELECT ferramenta, entrega, alvo, ok, mensagem, url FROM atlas.execucoes WHERE missao_id=$1 ORDER BY em`, [m.id]);
      await q(`UPDATE atlas.missoes SET entrega=$2 WHERE id=$1`, [m.id, calcularEntrega(est?.estado ?? "concluida", ex, await recusasDaMissao(m.id))]);
    } catch (e: any) { console.error(`entrega da missão ${m.id}: ${e.message}`); }
    // Registro do pacote (ex.: nota no Obsidian), em segundo plano.
    const [fim] = await q<any>(`SELECT * FROM atlas.missoes WHERE id=$1`, [m.id]);
    if (fim?.origem === "mensageiro") await aoTerminarDoMensageiro(m.id, fim);
    if (fim) void doPacote.aoTerminarMissao({ ...fim, comando_retomar: fim.sessao && MOTORES[fim.motor]?.comandoTerminal ? cmdComPacote(MOTORES[fim.motor].comandoTerminal!(fim.sessao), INSTANCIA?.id) : null });
  }
  void processarFila();
}

export async function intervir(id: number, texto: string, anexos: string[] = [], quem = "operador"): Promise<boolean> {
  const exec = ativas.get(id);
  if (!exec) return false;
  await vincularAnexos(anexos, id, "intervencao");
  const resumo = await resumoDosAnexos(anexos);
  await registrarEvento(q, id, "intervencao", { texto, anexos: resumo }, quem);
  exec.enviar(texto + listaDeAnexos(resumo), await anexosProntos(anexos));
  return true;
}

/** Troca o modo da missão (Shift+Tab na tela): grava, respeita o teto do agente e, rodando, avisa o harness. */
export async function mudarModo(id: number, pedida: string): Promise<{ autonomia: string }> {
  const [m] = await q<any>(`SELECT agente, fase, estado FROM atlas.missoes WHERE id=$1`, [id]);
  if (!m) throw new Error("missão não existe");
  const ag = agentes().find((a) => a.id === m.agente);
  const autonomia = limitarAutonomia(normalizarAutonomia(pedida), ag?.autonomiaMax);
  await q(`UPDATE atlas.missoes SET autonomia=$2 WHERE id=$1`, [id, autonomia]);
  await ativas.get(id)?.mudarModo?.(modoDoHarness(autonomia, m.fase));
  return { autonomia };
}

export async function interromper(id: number): Promise<boolean> {
  const [m] = await q<any>(`SELECT estado FROM atlas.missoes WHERE id=$1`, [id]);
  if (!m || ["concluida", "falhou", "cancelada"].includes(m.estado)) return false;
  await mudarEstado(id, "cancelada", { terminada_em: new Date(), erro: `interrompida por ${atlasConfig.operador}` });
  // The Mensageiro reply card (and card 4) belong to the request, not to this run: interrupting keeps them.
  await q(`UPDATE atlas.aprovacoes SET estado='expirada', decidida_em=now() WHERE missao_id=$1 AND estado='pendente' AND COALESCE(categoria,'') NOT IN ('mensageiro-resposta','mensageiro-continuar')`, [id]);
  // Read only now: the agent may have opened during the awaits above. Still preparing, the run sees the mark and stops.
  rodadas.pararSeAberta(id);
  await ativas.get(id)?.interromper();
  const [fim] = await q<any>(`SELECT origem, resultado, erro FROM atlas.missoes WHERE id=$1`, [id]);
  await aoTerminarDoMensageiro(id, fim);
  return true;
}

/** Continua uma missão encerrada, na mesma sessão (só motores com retomada). */
export async function continuar(id: number, texto: string, anexos: string[] = [], quem = "operador"): Promise<boolean> {
  const [m] = await q<any>(`SELECT * FROM atlas.missoes WHERE id=$1`, [id]);
  if (!m || !m.sessao || rodadas.tem(id) || !MOTORES[m.motor].capacidades.retomarNoTerminal) return false;
  await vincularAnexos(anexos, id, "intervencao");
  // Conversa com o plano pronto: segue na fase de plano (só lendo) e entrega o plano de novo.
  if (m.fase === "plano-pronto") {
    await q(`UPDATE atlas.missoes SET fase='plano' WHERE id=$1`, [id]);
    await q(`UPDATE atlas.aprovacoes SET estado='expirada', decidida_em=now(), observacao='substituído pela conversa' WHERE missao_id=$1 AND ferramenta='plano' AND estado='pendente'`, [id]);
  }
  await registrarEvento(q, id, "intervencao", { texto, anexos: await resumoDosAnexos(anexos) }, quem);
  await mudarEstado(id, "rodando");
  void rodar(m, { sessao: m.sessao, texto, anexos });
  return true;
}

/** Missões que estavam rodando quando o atlas-core caiu não têm mais processo. */
export async function recuperarAoIniciar(): Promise<void> {
  // Plano pronto não tem processo vivo: só espera o clique do operador, sobrevive ao reinício.
  const orfas = await q<any>(`SELECT id, origem FROM atlas.missoes WHERE estado IN ('rodando','aguardando') AND fase IS DISTINCT FROM 'plano-pronto'`);
  for (const o of orfas) {
    await mudarEstado(o.id, "falhou", { terminada_em: new Date(), erro: "o atlas-core reiniciou durante a missão" });
    await aoTerminarDoMensageiro(o.id, { origem: o.origem, resultado: null, erro: "o atlas-core reiniciou durante a missão" });
  }
  // O plano e o cartão de um pedido do terminal não dependem de processo vivo: esperam a pessoa (pedidos-banco.ts).
  await q(`UPDATE atlas.aprovacoes a SET estado='expirada', decidida_em=now() WHERE estado='pendente' AND ferramenta <> 'plano'
             AND NOT EXISTS (SELECT 1 FROM atlas.pedidos p WHERE p.aprovacao_id=a.id)
             AND COALESCE(a.categoria,'') NOT IN ('mensageiro-pedido','mensageiro-resposta','mensageiro-continuar')`);
}

/** Decisão do operador sobre o plano: aprovar (executa na mesma sessão), refazer, ou recusar. */
export async function decidirPlano(id: number, decisao: "aprovar" | "refazer" | "recusar", texto: string | null): Promise<{ ok: boolean; erro?: string }> {
  const [m] = await q<any>(`SELECT * FROM atlas.missoes WHERE id=$1`, [id]);
  if (!m || m.fase !== "plano-pronto") return { ok: false, erro: "esta missão não tem plano esperando aprovação" };
  const obs = (texto ?? "").trim().slice(0, 4000) || null;
  await q(`UPDATE atlas.aprovacoes SET estado=$2, decidida_em=now(), observacao=$3, conta=$4 WHERE missao_id=$1 AND ferramenta='plano' AND estado='pendente'`,
    [id, decisao === "aprovar" ? "aprovada" : "negada", obs, contaAtual()]);
  await registrarEvento(q, id, "aprovacao", { estado: decisao === "aprovar" ? "aprovada" : "negada", ferramenta: "plano", resumo: `plano ${decisao === "aprovar" ? "aprovado" : decisao === "refazer" ? "devolvido para refazer" : "recusado"}`, observacao: obs }, "operador");
  if (decisao === "recusar") {
    await mudarEstado(id, "concluida", { fase: "plano-recusado", terminada_em: new Date() });
    await q(`UPDATE atlas.missoes SET entrega=$2 WHERE id=$1`, [id, calcularEntrega("concluida", [], 1)]);
    await aoTerminarDoMensageiro(id, { origem: m.origem, resultado: m.resultado ? `Plano recusado aqui${obs ? `: ${obs}` : ""}.\n\n${m.resultado}` : null, erro: null });
    const [fim] = await q<any>(`SELECT * FROM atlas.missoes WHERE id=$1`, [id]);
    void doPacote.aoTerminarMissao({ ...fim, comando_retomar: fim.sessao && MOTORES[fim.motor]?.comandoTerminal ? cmdComPacote(MOTORES[fim.motor].comandoTerminal!(fim.sessao), INSTANCIA?.id) : null });
    return { ok: true };
  }
  if (!m.sessao || !MOTORES[m.motor].capacidades.retomarNoTerminal) return { ok: false, erro: "este motor não continua a sessão; inicie uma missão nova com o plano" };
  await q(`UPDATE atlas.missoes SET fase=$2, estado='aguardando' WHERE id=$1`, [id, decisao === "aprovar" ? "execucao" : "plano"]);
  const msg = decisao === "aprovar" ? mensagemPlanoAprovado(obs) : mensagemRefazerPlano(obs ?? "refaça o plano");
  await registrarEvento(q, id, "intervencao", { texto: msg }, "operador");
  await mudarEstado(id, "rodando");
  void rodar(m, { sessao: m.sessao, texto: msg });
  return { ok: true };
}

export function estaAtiva(id: number) { return rodadas.tem(id); }
