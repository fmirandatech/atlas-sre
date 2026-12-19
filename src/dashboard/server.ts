#!/usr/bin/env node
/**
 * Painel do Atlas SRE. Serviço systemd nativo (não container: o bind-mount do
 * Docker Desktop no WSL tinha corrida de boot e o painel do plantão subia vazio).
 *
 * Bind em 127.0.0.1 e SÓ LEITURA: a UI nunca executa comando nem dispara ação em
 * sistema nenhum — mesma invariante do painel do plantão. Não há autenticação
 * porque não há superfície para expor.
 */
import { escritaPermitida, hostPermitido, guardaDaEntrada, origensProprias, injetarBase, injetarConta, contaDaEntrada, pacotesVisiveis } from "./origem.ts";
import { segredoPreguicoso } from "../entrada/segredo.ts";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { config, INSTANCIA, ROOT } from "../config.ts";
import { carregarCatalogos } from "../executor/catalogo.ts";
import { doPacote } from "../core/pacote.ts";

/** Nome curto e descritivo de cada ação do catálogo, para o painel não mostrar o id técnico. */
function nomesDasAcoes(): Record<string, string> {
  try {
    return Object.fromEntries(carregarCatalogos(doPacote.acoes).map((a) => [a.id, a.descricao.split(/[,.]/)[0]]));
  } catch { return {}; }
}
import { q, pool } from "../db/client.ts";
import { HOSTNAME, reduzirSerie, citaHost } from "../host/serie.ts";

/** Ficha do host (núcleo): inventário, medidas e série de 7 dias, findings e missões. */
async function fichaHost(nome: string) {
  if (!HOSTNAME.test(nome)) return { erro: "hostname inválido" };
  const [h] = await q<any>(
    `SELECT hostname, host(ip) AS ip, ambiente, classe, cluster, papel, grupos, procedencia, protegido, protegido_motivo,
            verificado_em, verificado_obs, ativo
       FROM atlas.hosts WHERE upper(hostname)=upper($1)`, [nome]);
  const hostname = h?.hostname ?? nome.toUpperCase();
  const [run] = await q<any>(`SELECT id, finished_at FROM atlas.health_runs WHERE finished_at IS NOT NULL AND sensor='prometheus' ORDER BY id DESC LIMIT 1`);
  const atuais = run ? await q<any>(
    `SELECT metric, value, severity FROM atlas.health_samples WHERE run_id=$1 AND hostname=$2 ORDER BY metric`, [run.id, hostname]) : [];
  const brutos = await q<any>(
    `SELECT s.metric, extract(epoch FROM r.started_at)::bigint AS t, max(s.value) AS v
       FROM atlas.health_samples s JOIN atlas.health_runs r ON r.id=s.run_id
      WHERE s.hostname=$1 AND r.started_at > now() - interval '7 days' AND s.metric NOT LIKE 'disk_eta:%' AND s.value IS NOT NULL
      GROUP BY s.metric, r.started_at ORDER BY r.started_at`, [hostname]);
  const series: Record<string, Array<[number, number]>> = {};
  for (const b of brutos) (series[b.metric] ??= []).push([Number(b.t), Number(b.v)]);
  for (const k of Object.keys(series)) series[k] = reduzirSerie(series[k], 200);
  const findings = await q<any>(
    `SELECT id, source, severity, pior_severity, familia, titulo, valor, status, first_seen, last_seen, resolved_at, ocorrencias
       FROM atlas.findings WHERE hostname=$1 AND (status='aberto' OR resolved_at > now() - interval '30 days')
      ORDER BY (status='aberto') DESC, coalesce(resolved_at, last_seen) DESC LIMIT 60`, [hostname]);
  const recentes = await q<any>(
    `SELECT id, titulo, estado, agente, criada_em, terminada_em, custo_usd, contexto_tipo, contexto_ref, pedido
       FROM atlas.missoes WHERE criada_em > now() - interval '90 days' ORDER BY id DESC LIMIT 400`);
  const missoes = recentes.filter((m) => citaHost(`${m.titulo} ${m.contexto_ref ?? ""} ${m.pedido}`, hostname))
    .slice(0, 20).map(({ pedido, ...m }) => m);
  // Fora do inventário: inventario null (o Atlas trata como produção).
  return { hostname, inventario: h ?? null, run: run ?? null, atuais, series, findings, missoes };
}

const UI_DIST = join(ROOT, "ui", "dist");

/**
 * Saúde da infra a partir do último run do sensor de saúde do pacote,
 * agrupada pelos clusters do inventário. "Sem telemetria" é separado em
 * "datasource fora" e "não instrumentado": as duas pedem ações diferentes.
 */
async function saudeInfra() {
  const [run] = await q<any>(
    `SELECT id, started_at, finished_at, status, degraded FROM atlas.health_runs
      WHERE finished_at IS NOT NULL AND sensor='prometheus' ORDER BY id DESC LIMIT 1`);
  if (!run) return { run: null, clusters: [], coletores: [], fora_inventario: [] };

  const hosts = await q<any>(
    `SELECT h.hostname, h.ambiente, h.classe, h.cluster, h.papel, h.protegido,
            (SELECT json_agg(json_build_object('metric', s.metric, 'value', s.value, 'severity', s.severity)
                             ORDER BY s.metric)
               FROM atlas.health_samples s WHERE s.run_id=$1 AND s.hostname=h.hostname) AS medidas
       FROM atlas.hosts h WHERE h.ativo ORDER BY h.cluster, h.hostname`, [run.id]);

  const ORDEM: Record<string, number> = { ok: 0, "no-data": 1, warn: 2, crit: 3 };
  const porCluster = new Map<string, any>();
  for (const h of hosts) {
    const c = porCluster.get(h.cluster) ?? {
      cluster: h.cluster, ambiente: h.ambiente, classe: h.classe, total: 0, com_telemetria: 0,
      pior: "ok", problemas: [] as any[], sem_telemetria: [] as string[], hosts: [] as any[],
    };
    c.total++;
    const medidas: any[] = h.medidas ?? [];
    // Cada host com a pior medida dele: o mapa estelar desenha um planeta por host.
    const piorHost = medidas.length
      ? medidas.reduce((p: string, m: any) => (ORDEM[m.severity] > ORDEM[p] ? m.severity : p), "ok")
      : "no-data";
    c.hosts.push({
      hostname: h.hostname, papel: h.papel, protegido: h.protegido, pior: piorHost,
      medidas: medidas.map((m: any) => ({ metrica: m.metric, valor: m.value, sev: m.severity })),
    });
    if (medidas.length) {
      c.com_telemetria++;
      for (const m of medidas) {
        if (m.severity === "ok") continue;
        if (ORDEM[m.severity] > ORDEM[c.pior]) c.pior = m.severity;
        c.problemas.push({ hostname: h.hostname, papel: h.papel, ...m });
      }
    } else {
      c.sem_telemetria.push(h.hostname);
    }
    porCluster.set(h.cluster, c);
  }

  // O cartão do cluster também reflete os findings de workload (k8s/swarm), não só
  // métrica de host: senão um cluster aparece "ok" com 8 deployments sem réplica.
  const fw = await q<any>(
    `SELECT cluster, count(*)::int AS n,
            CASE WHEN bool_or(severity='crit') THEN 'crit' WHEN bool_or(severity='warn') THEN 'warn' ELSE 'ok' END AS pior
       FROM atlas.findings WHERE status='aberto' AND source IN ('kube','swarm') AND cluster IS NOT NULL
      GROUP BY cluster`);
  for (const f of fw) {
    const c = porCluster.get(f.cluster);
    if (!c) continue;
    if (ORDEM[f.pior] > ORDEM[c.pior]) c.pior = f.pior;
    c.workloads_fora = f.n;
  }

  const fora = Object.keys(run.degraded ?? {});
  const clusters = [...porCluster.values()].map((c) => {
    const ds = doPacote.datasourceDoCluster(c.cluster);
    let cobertura = c.com_telemetria === c.total ? "completa" : c.com_telemetria ? "parcial" : "nenhuma";
    let motivo: string | null = null;
    if (cobertura !== "completa" && ds && fora.includes(ds)) motivo = `datasource ${ds} fora nesta rodada`;
    else if (cobertura === "nenhuma") motivo = "não instrumentado (sem série no Prometheus)";
    if (cobertura === "nenhuma" && c.pior === "ok") c.pior = "no-data";
    c.problemas.sort((a: any, b: any) => ORDEM[b.severity] - ORDEM[a.severity]);
    return { ...c, datasource: ds, cobertura, motivo };
  }).sort((a, b) => ORDEM[b.pior] - ORDEM[a.pior] || a.cluster.localeCompare(b.cluster));

  const coletores = await q<any>(
    `SELECT datasource, scope, up, total FROM atlas.collector_status
      WHERE run_id=$1 AND up < total ORDER BY datasource, scope`, [run.id]);
  const foraInv = await q<any>(
    `SELECT DISTINCT datasource, instance FROM atlas.health_samples
      WHERE run_id=$1 AND hostname IS NULL ORDER BY 1,2`, [run.id]);

  return { run, clusters, coletores, fora_inventario: foraInv };
}

const rotas: Record<string, (url: URL) => Promise<unknown>> = {
  // Pacotes do registro, para o seletor e o sino (nomes e portas; nenhum conteúdo).
  // Alertas do Grafana (núcleo, quando o pacote declara alertas:): disparando e os resolvidos nas últimas 24 h.
  "/api/grafana/alertas": async () => {
    const { lerMapaAlertas } = await import("../core/alertas/mapa.ts");
    const { pastaDaMissao } = await import("../core/motores/ambiente.ts");
    const m = lerMapaAlertas(pastaDaMissao());
    if (!m) return { alertas: [], lido_em: null, grafana: null, erro: "este pacote não declara alertas" };
    const alertas = await q<any>(
      `SELECT chave, dados, severidade, ambiente, cluster, desde, status, primeira_vez, ultima_vez, resolvido_em, chamado_key, chamado_em
         FROM atlas.alertas_grafana
        WHERE (status='disparando' OR resolvido_em > now() - interval '24 hours')
        ORDER BY (status='disparando') DESC, (severidade='critica') DESC, (ambiente='prod') DESC, desde`);
    const { casaRegra } = await import("../core/alertas/agrupar.ts");
    const [ultimo] = await q<any>(`SELECT max(ultima_vez) AS lido_em FROM atlas.alertas_grafana`);
    const [leitura] = await q<any>(`SELECT em, ok, erro, ultima_ok FROM atlas.alertas_grafana_leitura WHERE id=1`).catch(() => []);
    return {
      alertas: alertas.filter((a: any) => !casaRegra(m.ignorar, a.dados ?? {})),
      lido_em: leitura?.ultima_ok ?? ultimo?.lido_em ?? null, grafana: m.grafana.url,
      ...(leitura && !leitura.ok ? { erro_leitura: `a última leitura do Grafana falhou (${leitura.erro ?? "sem detalhe"}); a tela mostra o retrato de ${leitura.ultima_ok ?? "antes"}` } : {}),
    };
  },
  "/api/pacotes": async () => {
    const { lerRegistro } = await import("../registro.ts");
    const atual = process.env.ATLAS_PACOTE ?? null;
    return { pacotes: pacotesVisiveis(lerRegistro(), atual, config.entrada.atras).map((r) => ({ id: r.id, nome: r.nome, porta_web: r.porta_web, porta_core: r.porta_core, atual: r.id === atual })) };
  },
  "/api/infra": () => saudeInfra(),

  // Temas (embutidos e os do usuário em ~/.config/atlas/temas/), já validados, e o padrão da instalação.
  // Tema ruim vira item recusado com o motivo: esta rota não falha por causa de tema.
  "/api/temas": async () => {
    const { listaDeTemas } = await import("../temas/servidor.ts");
    const { lerTemaDaInstalacao } = await import("../config.ts");
    return listaDeTemas({ configurado: lerTemaDaInstalacao() });
  },

  // Executor (fase 5): o que o Atlas faria (sombra) ou fez (real), e a taxa de
  // concordância do operador por ação, que decide quando uma ação pode ser liberada.
  "/api/acoes": async () => {
    const acoes = await q<any>(
      `SELECT a.id, a.criado_em, a.acao, a.modo, a.status, a.motivo, a.host, a.cluster, a.alvo_ref, a.titulo,
              a.comandos, a.antes, a.depois, a.avaliacao, a.avaliacao_obs, a.avaliado_em,
              f.titulo AS finding_titulo, f.status AS finding_status
         FROM atlas.acoes a LEFT JOIN atlas.findings f ON f.id=a.finding_id
        WHERE a.criado_em > now() - interval '30 days'
        ORDER BY (a.avaliacao IS NULL AND a.status='proposta') DESC, a.criado_em DESC LIMIT 300`);
    const placar = await q<any>(
      `SELECT acao, min(criado_em) AS desde, count(*) FILTER (WHERE status='proposta')::int AS propostas,
              count(*) FILTER (WHERE avaliacao IS NOT NULL)::int AS avaliadas,
              count(*) FILTER (WHERE avaliacao='concordo')::int AS concordo,
              count(*) FILTER (WHERE status='executada')::int AS executadas
         FROM atlas.acoes GROUP BY acao ORDER BY acao`);
    return { acoes, placar, nomes: nomesDasAcoes(), modo: config.executor.modo, liberadas: config.executor.acoes };
  },

  // Findings abertos e os resolvidos nas últimas 24h (para ver o que se resolveu sozinho).
  "/api/findings": async () => ({
    abertos: await q<any>(
      `SELECT id, fingerprint, source, severity, pior_severity, hostname, cluster, classe, familia, titulo,
              valor, evidencia, historico, first_seen, last_seen, ocorrencias
         FROM atlas.findings WHERE status='aberto'
        ORDER BY (severity='crit') DESC, (classe='prod') DESC, first_seen`),
    resolvidos: await q<any>(
      `SELECT id, titulo, severity, pior_severity, classe, first_seen, resolved_at
         FROM atlas.findings WHERE status='resolvido' AND resolved_at > now() - interval '24 hours'
        ORDER BY resolved_at DESC LIMIT 30`),
  }),

  // Ficha do host (clique no host da Astrometria).
  "/api/host": async (url) => fichaHost(url.searchParams.get("nome") ?? ""),

  // Última checagem de cada certificado.
  "/api/certs": async () =>
    q<any>(
      `SELECT DISTINCT ON (target) target, servername, not_after, dias, subject, issuer, confiavel, erro,
              severity, checked_at
         FROM atlas.cert_checks ORDER BY target, checked_at DESC`),
};

// Diário em Markdown (núcleo, quando o pacote declara diario:) vence as rotas do pacote com o mesmo caminho.
const rotasDoDiarioNucleo = await (async () => {
  const { rotasDoDiario } = await import("../core/diario/ler.ts");
  const { diarioDoPacote } = await import("../core/diario/gravar.ts");
  return Object.fromEntries(Object.entries(rotasDoDiario(async () => (await diarioDoPacote())?.mapa ?? null, (sql, p) => q(sql, p as any[]))).map(([k, f]) => [`GET ${k}`, f]));
})();
// Briefing e frentes (núcleo, quando o pacote declara briefing: e frentes:).
const rotasDoBriefingNucleo = await (async () => {
  const { pastaDaMissao } = await import("../core/motores/ambiente.ts");
  const { lerMapaBriefing, lerMapaFrentes } = await import("../core/briefing/mapa.ts");
  const { rotasDoBriefing, rotasDasFrentes } = await import("../core/briefing/rotas.ts");
  const pasta = pastaDaMissao();
  let b = null, f = null;
  try { b = lerMapaBriefing(pasta); f = lerMapaFrentes(pasta); } catch (e: any) { console.error(`briefing/frentes: ${e.message}`); }
  return { ...(b ? rotasDoBriefing() : {}), ...(f ? rotasDasFrentes() : {}) };
})();
const rotasDoPacote = { ...await doPacote.rotasWeb(), ...rotasDoDiarioNucleo, ...rotasDoBriefingNucleo };

const ORIGENS_PROPRIAS = origensProprias(config.dashboard.port, config.entrada.atras ? [config.entrada.origem, ...config.entrada.extras] : undefined);
const segredoDaEntrada = segredoPreguicoso(INSTANCIA?.id);

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${config.dashboard.host}`);
  if (INSTANCIA && !hostPermitido(req.headers.host, [config.dashboard.port])) {
    res.writeHead(421, { "content-type": "text/plain; charset=utf-8" }).end("endereço não aceito: use http://127.0.0.1:<porta>");
    return;
  }
  const guarda = guardaDaEntrada(req.method ?? "GET", req.headers, { atras: config.entrada.atras, segredo: segredoDaEntrada(), entradaOrigem: config.entrada.origem, id: INSTANCIA?.id ?? "" });
  if (guarda !== "ok") {
    if (guarda === "recusar") res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("este pacote só atende pela entrada do Atlas");
    else res.writeHead(302, { location: guarda.redirecionar }).end();
    return;
  }
  if (!escritaPermitida(req.method ?? "GET", String(req.headers.origin ?? ""), ORIGENS_PROPRIAS)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("escrita só pela própria interface do Atlas");
    return;
  }
  try {
    // Anexo de missão (miniatura e download). Só leitura; id validado, caminho preso a state/anexos.
    const ax = url.pathname.match(/^\/api\/anexos\/([0-9a-f-]{36})$/);
    if (ax && req.method === "GET") {
      const { caminhoDoAnexo } = await import("../core/anexos.ts");
      const [a] = await q<any>(`SELECT nome, tipo, ext FROM atlas.anexos WHERE id=$1`, [ax[1]]);
      if (!a) { res.writeHead(404).end("anexo não encontrado"); return; }
      const dados = readFileSync(caminhoDoAnexo(ax[1], a.ext));
      const inline = /^image\/|^application\/pdf$/.test(a.tipo) && url.searchParams.get("baixar") !== "1";
      res.writeHead(200, {
        "content-type": a.tipo, "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
      }).end(dados);
      return;
    }

    // Avaliação de uma proposta do executor: grava a opinião do operador. Não executa nada.
    const av = url.pathname.match(/^\/api\/acoes\/(\d+)\/avaliar$/);
    if (av && req.method === "POST") {
      const avaliacao = url.searchParams.get("avaliacao");
      if (avaliacao !== "concordo" && avaliacao !== "discordo") {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("avaliacao deve ser concordo ou discordo");
        return;
      }
      const obs = (url.searchParams.get("obs") ?? "").slice(0, 500) || null;
      await q(`UPDATE atlas.acoes SET avaliacao=$2, avaliacao_obs=$3, avaliado_em=now() WHERE id=$1`, [Number(av[1]), avaliacao, obs]);
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify({ ok: true }));
      return;
    }

    const doPac = !rotas[url.pathname] ? rotasDoPacote[`${req.method} ${url.pathname}`] : undefined;
    if (doPac) {
      const r = await doPac(url);
      res.writeHead(r.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(r.corpo));
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      // Rota de recurso que nenhum pacote carregado oferece (ex.: modo demonstração).
      if (!rotas[url.pathname]) {
        res.writeHead(404, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify({ erro: "recurso não oferecido pelos pacotes carregados" }));
        return;
      }
    }
    const rota = req.method === "GET" ? rotas[url.pathname] : undefined;
    if (rota) {
      const data = await rota(url);
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify(data));
      return;
    }
    // Ponte (ui/dist) na raiz; páginas dos pacotes no prefixo delas (ex.: /v1).
    // Sem path traversal: só nomes simples, e "assets/<nome>" do build da Ponte.
    const prefixo = Object.keys(doPacote.paginas).find((p) => url.pathname === p || url.pathname.startsWith(p + "/"));
    const rel = (prefixo ? url.pathname.slice(prefixo.length) : url.pathname).replace(/^\/+/, "") || "index.html";
    const permitido = prefixo ? /^[A-Za-z0-9._-]+$/.test(rel) : /^(assets\/)?[A-Za-z0-9._-]+$/.test(rel);
    if (!permitido) {
      res.writeHead(404).end("não encontrado");
      return;
    }
    const base = prefixo ? doPacote.paginas[prefixo] : UI_DIST;
    const TIPOS: Record<string, string> = {
      css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", html: "text/html; charset=utf-8",
      woff2: "font/woff2", woff: "font/woff", svg: "image/svg+xml", json: "application/json",
    };
    const tipo = TIPOS[rel.split(".").pop() ?? ""] ?? "application/octet-stream";
    // Ler ANTES de escrever o header: se o arquivo não existe, o catch ainda
    // precisa poder responder 404 (writeHead duas vezes derruba o processo).
    let corpo: Buffer | string = readFileSync(join(base, rel));
    // A ponte precisa saber a porta publicada do core (em container pode não ser 8789).
    if (!prefixo && rel === "index.html") {
      corpo = corpo.toString("utf8").replace(/(<meta name="atlas-core-porta" content=")\d*(")/, `$1${config.core.portaPublica}$2`);
      if (config.entrada.atras) {
        corpo = injetarBase(corpo, req.headers["x-atlas-base"]);
        corpo = injetarConta(corpo, contaDaEntrada(req.headers, segredoDaEntrada()));
      }
    }
    res.writeHead(200, { "content-type": tipo, ...(rel.startsWith("assets/") ? { "cache-control": "public, max-age=31536000, immutable" } : {}) });
    res.end(corpo);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (res.headersSent) { res.end(); return; }
    res.writeHead(msg.includes("ENOENT") ? 404 : 500, { "content-type": "text/plain; charset=utf-8" });
    res.end(msg.includes("ENOENT") ? "não encontrado" : `erro: ${msg}`);
  }
});

server.listen(config.dashboard.port, config.dashboard.host, () => {
  console.log(`atlas painel em http://${config.dashboard.host}:${config.dashboard.port}`);
});

for (const sinal of ["SIGINT", "SIGTERM"] as const) {
  process.on(sinal, () => {
    server.close(() => void pool.end().then(() => process.exit(0)));
  });
}
