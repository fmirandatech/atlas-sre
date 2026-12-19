/**
 * Rotas do núcleo na estação Configuração (as do pacote vêm por rotasCore):
 *   /config/atlas     atlas.config.yaml: operador, motor padrão, modelo por perfil, missões
 *   /config/estacoes  agenda de cada estação (drop-in de systemd; pausada continua pausada)
 * Toda mudança vai para atlas.config_mudancas.
 */
import { assumir, configAssumir, gravarAssumir, opcoesNestaMaquina, rotuloDoModo, validarAssumir } from "./assumir.ts";
import { validarAutomatico } from "./autonomia.ts";
import { execFile } from "node:child_process";
import { q } from "../db/client.ts";
import { config, INSTANCIA, segredosDoPacote } from "../config.ts";
import { rotasDePacotes, unidadeDoCore } from "./config-pacotes.ts";
import { CAMINHO_REGISTRO } from "../registro.ts";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { lerConfiguracao, gravarSecao, mesclar, CAMINHO_CONFIG } from "./configuracao.ts";
import { agendaDasEstacoes, definirAgenda, agendaPadrao } from "./estacoes.ts";
import type { RotaCore } from "./pacote.ts";
import { readFileSync, existsSync } from "node:fs";
import { parse as parseYaml } from "yaml";

const ok = (corpo: unknown, status = 200) => ({ status, corpo });
const erro = (e: any) => ok({ erro: e.message ?? String(e) }, 400);
const MOTORES = ["claude", "proprio"];
const RE_TEXTO = /^[^\n\r|#\u0000-\u001f]{1,60}$/;
const RE_MODELO = /^[A-Za-z0-9._:/-]{1,100}$/;

async function emAndamento(): Promise<number> {
  const [r] = await q<any>(`SELECT count(*)::int AS n FROM atlas.missoes WHERE estado IN ('fila','rodando','aguardando')`);
  return r.n;
}

/** Valida o formulário e devolve as três seções do yaml (operador, motores, missoes). */
export function validarAtlas(b: any) {
  const operador = String(b?.operador ?? "").trim();
  if (!RE_TEXTO.test(operador)) throw new Error("operador: uma linha, sem # nem |");
  const padrao = String(b?.motores?.padrao ?? "claude");
  if (!MOTORES.includes(padrao)) throw new Error("motor padrão desconhecido");
  const perfis = (x: any) => Object.fromEntries(["rapido", "forte", "maximo"].map((p) => [p, String(x?.[p] ?? "").trim()]).filter(([, v]) => v)
    .map(([p, v]) => { if (!RE_MODELO.test(v)) throw new Error(`modelo inválido: ${v}`); return [p, v]; }));
  const claude = perfis(b?.motores?.claude?.perfis);
  for (const p of ["rapido", "forte", "maximo"]) if (!claude[p]) throw new Error("o motor claude precisa de modelo nos três perfis");
  const proprio = perfis(b?.motores?.proprio?.perfis);
  if (padrao === "proprio" && !proprio.forte) throw new Error("para usar o motor próprio como padrão, informe ao menos o modelo do perfil forte");
  const n = (v: any, min: number, max: number, nome: string) => {
    const x = Number(v);
    if (!Number.isFinite(x) || x < min || x > max) throw new Error(`${nome}: entre ${min} e ${max}`);
    return x;
  };
  const missoes = {
    simultaneas: Math.round(n(b?.missoes?.simultaneas, 1, 6, "missões ao mesmo tempo")),
    teto_usd: n(b?.missoes?.teto_usd, 0.1, 50, "teto de custo por missão"),
    max_turnos: Math.round(n(b?.missoes?.max_turnos, 5, 200, "máximo de turnos")),
  };
  const motores = { padrao, claude: { perfis: claude }, proprio: { perfis: proprio } };
  mesclar({ operador, motores, missoes });     // a mesma checagem que o core faz ao subir
  return { operador, motores, missoes };
}

export function rotasDoNucleo(emUso: () => ReturnType<typeof lerConfiguracao>): Record<string, RotaCore> {
  const pacotes = rotasDePacotes({
    registro: process.env.ATLAS_REGISTRO || CAMINHO_REGISTRO, segredos: dirname(segredosDoPacote("x")), home: homedir(), raizAtlas: config.root,
    instancia: INSTANCIA ? { id: INSTANCIA.id, pasta: INSTANCIA.pasta } : null,
    systemctl: (args) => new Promise((res, rej) => execFile("systemctl", ["--user", ...args], { timeout: 15000 }, (e, so) => e ? rej(e) : res(String(so)))),
    registrar: async (resumo, operacao) => { await q(`INSERT INTO atlas.config_mudancas (alvo, resumo, operacao) VALUES ('pacotes',$1,$2)`, [resumo, operacao]); },
  });
  return {
    ...pacotes,
    "GET /config/atlas": async () => {
      const arquivo = existsSync(CAMINHO_CONFIG) ? parseYaml(readFileSync(CAMINHO_CONFIG, "utf8")) ?? {} : {};
      const noArquivo = mesclar(arquivo, {});
      const valendo = emUso();
      // O core lê o arquivo ao subir: o que mudou depois só vale depois de reiniciar.
      const pendente = JSON.stringify([noArquivo.operador, noArquivo.motores, noArquivo.missoes]) !== JSON.stringify([valendo.operador, valendo.motores, valendo.missoes]);
      return ok({ arquivo: noArquivo, valendo, pendente, em_andamento: await emAndamento(), motores: MOTORES });
    },
    "POST /config/atlas": async (_u, b) => {
      try {
        const v = validarAtlas(b);
        gravarSecao("operador", v.operador); gravarSecao("motores", v.motores); gravarSecao("missoes", v.missoes);
        await q(`INSERT INTO atlas.config_mudancas (alvo, resumo, operacao) VALUES ('atlas',$1,$2)`,
          [`Atlas: operador ${v.operador}, motor ${v.motores.padrao}, ${v.missoes.simultaneas} missões, teto US$ ${v.missoes.teto_usd}`, v]);
        return ok({ ok: true });
      } catch (e) { return erro(e); }
    },
    // Aprovação automática fora de produção (lista branca). Lida a cada decisão do portão.
    "GET /config/automatico": async () => ok({ atual: lerConfiguracao().portao.automatico }),
    "POST /config/automatico": async (_u, b) => {
      try {
        const v = validarAutomatico(b);
        gravarSecao("portao", { automatico: v });
        await q(`INSERT INTO atlas.config_mudancas (alvo, resumo, operacao) VALUES ('atlas',$1,$2)`,
          [`aprovação automática fora de produção: ${v.ligado ? "ligada" : "desligada"}, ${v.comandos.length} regra(s)${v.catalogo ? " + catálogo" : ""}`, v]);
        return ok({ ok: true, atual: v });
      } catch (e) { return erro(e); }
    },
    // Onde assumir a sessão de uma missão: vale no próximo clique, sem reiniciar.
    "GET /config/assumir": async () => ok({ atual: configAssumir(), opcoes: await opcoesNestaMaquina() }),
    "POST /config/assumir": async (_u, b) => {
      try {
        const v = validarAssumir(b);
        // O terminal é escolha da pessoa nesta máquina: vai para o arquivo geral e vale em todos os pacotes.
        gravarAssumir(v);
        await q(`INSERT INTO atlas.config_mudancas (alvo, resumo, operacao) VALUES ('atlas',$1,$2)`, [`assumir sessão: ${rotuloDoModo(v)}`, v]);
        return ok({ ok: true, rotulo: rotuloDoModo(v) });
      } catch (e) { return erro(e); }
    },
    "POST /config/assumir/testar": async (_u, b) => {
      try {
        const v = validarAssumir(b);
        if (v.modo === "copiar") return ok({ ok: true, mensagem: "No modo copiar nada é aberto: o botão só copia o comando." });
        const cmd = `cd ${config.root} && echo 'Atlas: teste do botão assumir sessão. Pode fechar.'`;
        const r = await assumir({ cmd, cwd: config.root, titulo: "Atlas · teste", sessao: "teste", argv: ["bash", "-lc", `echo 'Atlas: teste do botão assumir sessão. Pode fechar.'; exec bash -l`] }, v);
        return ok({ ok: true, mensagem: r.mensagem });
      } catch (e) { return erro(e); }
    },
    "POST /config/atlas/reiniciar": async () => {
      const n = await emAndamento();
      if (n) return ok({ erro: `há ${n} missão(ões) na fila, rodando ou aguardando você: reiniciar agora as derrubaria` }, 409);
      // Responde antes: o systemd vai encerrar este processo logo em seguida.
      setTimeout(() => execFile("systemctl", ["--user", "restart", "--no-block", unidadeDoCore(INSTANCIA)]), 300);
      return ok({ ok: true, aviso: "reiniciando o atlas-core; a página reconecta em alguns segundos" }, 202);
    },

    "GET /config/estacoes": async () => ok(await agendaDasEstacoes()),
    "POST /config/estacoes/:id/agenda": async (_u, b, p) => {
      try {
        const r = await definirAgenda(p.id, b?.agenda);
        await q(`INSERT INTO atlas.config_mudancas (alvo, resumo, operacao) VALUES ('agenda',$1,$2)`, [`agenda de ${p.id}: ${r.agenda.join(" e ")}`, { id: p.id, ...r }]);
        return ok({ ok: true, ...r });
      } catch (e) { return erro(e); }
    },
    "POST /config/estacoes/:id/padrao": async (_u, _b, p) => {
      try {
        const r = await agendaPadrao(p.id);
        await q(`INSERT INTO atlas.config_mudancas (alvo, resumo, operacao) VALUES ('agenda',$1,$2)`, [`agenda de ${p.id}: voltou ao padrão`, { id: p.id, ...r }]);
        return ok({ ok: true });
      } catch (e) { return erro(e); }
    },
  };
}
