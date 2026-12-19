/**
 * Rotas da Configuração › Pacotes: listar os pacotes do registro, ler uma pasta e sugerir o pacote,
 * registrar (grava o .atlas/pacote.yaml e o registro), ativar (pede o atlas-provisionar@<id>, que é
 * quem cria o banco e liga a instância) e editar o pacote desta instância. A instância nunca toca no
 * Postgres como administrador: só pede ao systemd o provisionador.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { gravarRegistro, lerRegistro, novoPacote, validarPastaDoPacote, type PacoteDoRegistro } from "../registro.ts";
import { escreverPacoteYaml, sugerirPacote } from "./sugestao.ts";
import type { RotaCore } from "./pacote.ts";

export interface DepsPacotes {
  registro: string;                       // caminho do pacotes.yaml
  segredos: string;                       // pasta dos secrets-<id>.env e provisionar-<id>.json
  home: string;
  raizAtlas: string;
  instancia: { id: string; pasta: string } | null;
  systemctl: (args: string[]) => Promise<string>;
  registrar: (resumo: string, operacao: unknown) => Promise<void>;
  portaLivre?: (n: number) => boolean;
}

/** A unit do core desta instalação (em instância, a do pacote). */
export const unidadeDoCore = (inst: { id: string } | null) => inst ? `atlas-core@${inst.id}.service` : "atlas-core.service";

const ok = (corpo: unknown, status = 200) => ({ status, corpo });
const falha = (status: number, e: any) => ok({ erro: String(e?.message ?? e) }, status);
const RE_TEXTO = /^[^\n\r\u0000-\u001f]{0,200}$/;
const RE_CLI = /^[a-z0-9][a-z0-9_-]{0,30}$/;
const urlDe = (p: PacoteDoRegistro) => `http://127.0.0.1:${p.porta_web}/`;

export function rotasDePacotes(d: DepsPacotes): Record<string, RotaCore> {
  const ctx = { home: d.home, raizAtlas: d.raizAtlas };
  const preparar = (corpo: any) => {
    const pasta = String(corpo?.pasta ?? "").trim();
    const regs = lerRegistro(d.registro);
    const motivo = validarPastaDoPacote(pasta, regs, ctx);
    if (motivo) throw new Error(motivo);
    return { pasta, regs };
  };
  return {
    "GET /config/pacotes": async () => {
      const regs = lerRegistro(d.registro);
      const pacotes = await Promise.all(regs.map(async (p) => {
        const est = await d.systemctl(["show", `atlas-core@${p.id}.service`, "-p", "ActiveState"]).catch(() => "");
        const arq = join(d.segredos, `provisionar-${p.id}.json`);
        let provisionamento = null;
        try { if (existsSync(arq)) provisionamento = JSON.parse(readFileSync(arq, "utf8")); } catch { /* ilegível: sem estado */ }
        return { ...p, url: urlDe(p), atual: p.id === d.instancia?.id, estado: /ActiveState=(\S+)/.exec(est)?.[1] ?? "desconhecido", provisionamento };
      }));
      return ok({ atual: d.instancia?.id ?? null, pacotes });
    },

    "POST /config/pacotes/sugerir": async (_u, corpo) => {
      try {
        const { pasta, regs } = preparar(corpo);
        const sugestao = sugerirPacote(pasta);
        const pacote = novoPacote(regs, { nome: sugestao.nome, pasta, id: corpo?.id || undefined }, d.portaLivre);
        return ok({ pacote, sugestao });
      } catch (e) { return falha(400, e); }
    },

    "POST /config/pacotes": async (_u, corpo) => {
      let pacote: PacoteDoRegistro;
      let regs: PacoteDoRegistro[];
      const yaml = String(corpo?.yaml ?? "");
      try {
        const nome = String(corpo?.nome ?? "").trim();
        if (!nome || !RE_TEXTO.test(nome)) throw new Error("nome: uma linha, até 200 caracteres");
        const doc = parseYaml(yaml);
        if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("o pacote.yaml proposto não é um mapa YAML (nome, descricao, clis…)");
        const p = preparar(corpo);
        regs = p.regs;
        pacote = novoPacote(regs, { nome, pasta: p.pasta, id: corpo?.id || undefined }, d.portaLivre);
        // Com a entrada única instalada, o pacote já nasce atrás dela: abre em <entrada>/<id>/ ao ficar no ar.
        if (existsSync(join(d.segredos, "entrada.env"))) pacote = { ...pacote, atras_da_entrada: true };
      } catch (e) { return falha(400, e); }
      if (existsSync(join(pacote.pasta, ".atlas", "pacote.yaml")) && corpo?.substituir !== true) {
        return falha(409, new Error("a pasta já tem um .atlas/pacote.yaml; confirme a troca para substituir"));
      }
      try {
        escreverPacoteYaml(pacote.pasta, yaml, corpo?.substituir === true);
        gravarRegistro([...regs, pacote], d.registro);
        await d.registrar(`pacote ${pacote.id} registrado (${pacote.pasta})`, { pacote });
        return ok({ pacote: { ...pacote, url: urlDe(pacote) } }, 201);
      } catch (e) { return falha(500, e); }
    },

    "POST /config/pacotes/:id/ativar": async (_u, _c, params) => {
      const p = lerRegistro(d.registro).find((r) => r.id === params.id);
      if (!p) return falha(404, new Error(`pacote ${params.id} não está no registro`));
      await d.systemctl(["start", "--no-block", `atlas-provisionar@${p.id}.service`]);
      await d.registrar(`pacote ${p.id}: ativação pedida`, { id: p.id });
      return ok({ ok: true, aviso: `ativando o pacote ${p.nome}: o Atlas cria o banco e o usuário dele e liga os serviços` }, 202);
    },

    "GET /config/pacote": async () => {
      if (!d.instancia) return falha(400, new Error("esta instalação não roda um pacote do registro"));
      const arq = join(d.instancia.pasta, ".atlas", "pacote.yaml");
      const a: any = existsSync(arq) ? parseYaml(readFileSync(arq, "utf8")) ?? {} : {};
      return ok({ nome: a.nome ?? null, descricao: a.descricao ?? "", clis: Array.isArray(a.clis) ? a.clis.map(String) : [] });
    },

    "POST /config/pacote": async (_u, corpo) => {
      if (!d.instancia) return falha(400, new Error("esta instalação não roda um pacote do registro"));
      try {
        const nome = String(corpo?.nome ?? "").trim();
        const descricao = String(corpo?.descricao ?? "").trim();
        if (!nome || !RE_TEXTO.test(nome) || !RE_TEXTO.test(descricao)) throw new Error("nome e descrição: uma linha cada, até 200 caracteres");
        const clis = Array.isArray(corpo?.clis) ? corpo.clis.map(String) : [];
        const ruim = clis.find((c: string) => !RE_CLI.test(c));
        if (ruim !== undefined) throw new Error(`"${ruim}" não é o nome de uma CLI (sem caminho)`);
        const arq = join(d.instancia.pasta, ".atlas", "pacote.yaml");
        const atual = existsSync(arq) ? parseYaml(readFileSync(arq, "utf8")) ?? {} : {};
        const novo = { ...atual, nome, descricao, clis: [...new Set(clis)].sort() };
        escreverPacoteYaml(d.instancia.pasta, stringifyYaml(novo), true);
        await d.registrar(`pacote ${d.instancia.id}: nome, descrição e CLIs`, { nome, descricao, clis: novo.clis });
        return ok({ ok: true, aviso: "salvo; as CLIs valem na próxima missão" });
      } catch (e) { return falha(400, e); }
    },
  };
}
