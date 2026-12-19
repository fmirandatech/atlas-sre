/**
 * Rotas do cadastro da esteira (estação Configuração, abas Squads e Repositórios).
 * Toda gravação confere o caminho no provedor antes (só leitura) e vai para atlas.config_mudancas.
 */
import { q } from "../../db/client.ts";
import { doPacote, type RotaCore } from "../pacote.ts";
import { PAPEIS } from "./tipos.ts";
import { ErroProvedor } from "./tipos.ts";
import { analisarFalha, gastoDeHoje } from "./analise.ts";
import { lerConfiguracao, gravarSecao, validarEsteira } from "../configuracao.ts";
import { listarCadastro, montarProvedores, validarOrigem, validarRepositorio, validarSquad } from "./cadastro.ts";

const ok = (corpo: unknown, status = 200) => ({ status, corpo });
const erro = (e: any) => ok({ erro: e?.message ?? String(e) }, e instanceof ErroProvedor && e.status === 404 ? 404 : 400);
const registrar = (resumo: string, operacao: unknown) =>
  q(`INSERT INTO atlas.config_mudancas (alvo, resumo, operacao) VALUES ('esteira',$1,$2)`, [resumo, operacao]);

export function rotasEsteira(): Record<string, RotaCore> {
  const defs = () => doPacote.provedoresCI();
  const prov = (id: string) => { const p = montarProvedores(defs()).get(id); if (!p) throw new Error("provedor desconhecido"); return p; };
  const publico = () => defs().map(({ token: _t, ...d }) => d);

  return {
    "GET /config/esteira": async () => ok({ provedores: publico(), papeis: PAPEIS, ...(await listarCadastro()) }),

    // ---- falhas vigiadas (estação Esteira e painel da Ponte)
    "GET /esteira/falhas": async (u) => {
      const status = u.searchParams.get("status") === "todas" ? null : "aberta";
      const dias = Math.min(30, Math.max(1, Number(u.searchParams.get("dias") ?? 7) || 7));
      const falhas = await q<any>(`SELECT f.id, f.provedor, f.projeto_caminho, f.squad_id, s.nome AS squad, f.repositorio_id, r.papel AS repo_papel,
          f.pipeline_id, f.pipeline_url, f.ref, f.origem_pipeline, f.disparado_por, f.job_nome, f.job_url, f.stage, f.runner, f.failure_reason,
          f.linha_erro, f.assinatura_hash, f.classe, f.regra, f.dica, f.status, f.falhou_em, f.resolvida_em,
          CASE WHEN a.id IS NULL THEN NULL ELSE json_build_object('classe', a.classe, 'causa', a.causa, 'correcao', a.correcao, 'mensagem', a.mensagem,
            'repo_sugerido', a.repo_sugerido, 'confianca', a.confianca, 'origem', a.origem, 'custo_usd', a.custo_usd, 'criada_em', a.criada_em) END AS analise,
          (SELECT count(*)::int FROM atlas.esteira_falhas x WHERE x.provedor=f.provedor AND x.projeto_id=f.projeto_id AND coalesce(x.job_nome,'')=coalesce(f.job_nome,'')
             AND x.assinatura_hash=f.assinatura_hash AND x.falhou_em > now() - make_interval(days => $2)) AS vezes
        FROM atlas.esteira_falhas f LEFT JOIN atlas.squads s ON s.id=f.squad_id LEFT JOIN atlas.repositorios r ON r.id=f.repositorio_id
        LEFT JOIN atlas.esteira_analises a ON a.id=f.analise_id
       WHERE ($1::text IS NULL OR f.status=$1) AND f.falhou_em > now() - make_interval(days => $2)
       ORDER BY f.falhou_em DESC LIMIT 400`, [status, dias]);
      const [ia] = await q<any>(`SELECT coalesce(sum(custo_usd),0)::float AS gasto FROM atlas.esteira_analises WHERE criada_em >= date_trunc('day', now())`);
      const [v] = await q<any>(`SELECT max(lido_em) AS ultima, count(*)::int AS projetos, count(*) FILTER (WHERE erro IS NOT NULL)::int AS com_erro FROM atlas.esteira_cursores`);
      const cfg = lerConfiguracao().esteira;
      return ok({ falhas: falhas.map((f) => ({ ...f, id: Number(f.id), squad_id: f.squad_id == null ? null : Number(f.squad_id) })), vigia: v, ia: { ...cfg, gasto_hoje: ia.gasto } });
    },
    "GET /esteira/falhas/:id": async (_u, _b, p) => {
      const [f] = await q<any>(`SELECT f.*, s.nome AS squad, row_to_json(a) AS analise FROM atlas.esteira_falhas f LEFT JOIN atlas.squads s ON s.id=f.squad_id
          LEFT JOIN atlas.esteira_analises a ON a.id=f.analise_id WHERE f.id=$1`, [Number(p.id)]);
      return f ? ok({ ...f, id: Number(f.id) }) : ok({ erro: "falha não existe" }, 404);
    },
    "POST /esteira/falhas/:id/analisar": async (_u, _b, p) => {
      const r = await analisarFalha(Number(p.id), "botao");
      return r.ok ? ok(r) : ok({ erro: r.motivo }, /teto/.test(r.motivo ?? "") ? 429 : 400);
    },
    "GET /config/esteira/ia": async () => ok({ atual: lerConfiguracao().esteira, gasto_hoje: await gastoDeHoje() }),
    "POST /config/esteira/ia": async (_u, b) => {
      try {
        const v = validarEsteira(b);
        gravarSecao("esteira", v);
        await registrar(`análise por IA da esteira: ${v.ia_automatica ? "automática na 1ª vez" : "só pelo botão"}, teto US$ ${v.teto_diario_usd}/dia`, v);
        return ok({ ok: true, atual: v });
      } catch (e) { return erro(e); }
    },
    "POST /esteira/falhas/:id/ignorar": async (_u, _b, p) => {
      const r = await q(`UPDATE atlas.esteira_falhas SET status='ignorada' WHERE id=$1 AND status='aberta' RETURNING id`, [Number(p.id)]);
      return r.length ? ok({ ok: true }) : ok({ erro: "falha não está aberta" }, 409);
    },
    "POST /esteira/falhas/:id/reabrir": async (_u, _b, p) => {
      const r = await q(`UPDATE atlas.esteira_falhas SET status='aberta', resolvida_em=NULL WHERE id=$1 AND status<>'aberta' RETURNING id`, [Number(p.id)]);
      return r.length ? ok({ ok: true }) : ok({ erro: "falha já está aberta" }, 409);
    },

    // ---- squads
    "POST /config/esteira/squads": async (_u, b) => {
      try {
        const s = validarSquad(b);
        const [r] = await q<any>(`INSERT INTO atlas.squads (nome, descricao) VALUES ($1,$2) ON CONFLICT (nome) DO NOTHING RETURNING id`, [s.nome, s.descricao]);
        if (!r) return ok({ erro: `já existe uma squad "${s.nome}"` }, 409);
        await registrar(`squad nova: ${s.nome}`, s);
        return ok({ ok: true, id: Number(r.id) }, 201);
      } catch (e) { return erro(e); }
    },
    "POST /config/esteira/squads/:id": async (_u, b, p) => {
      try {
        const s = validarSquad(b);
        const r = await q(`UPDATE atlas.squads SET nome=$2, descricao=$3, ativo=$4 WHERE id=$1 RETURNING id`, [Number(p.id), s.nome, s.descricao, b?.ativo !== false]);
        if (!r.length) return ok({ erro: "squad não existe" }, 404);
        await registrar(`squad ${s.nome}: ${b?.ativo === false ? "pausada" : "atualizada"}`, { id: Number(p.id), ...s, ativo: b?.ativo !== false });
        return ok({ ok: true });
      } catch (e) { return erro(e); }
    },
    "POST /config/esteira/squads/:id/remover": async (_u, _b, p) => {
      const [r] = await q<any>(`DELETE FROM atlas.squads WHERE id=$1 RETURNING nome`, [Number(p.id)]);
      if (!r) return ok({ erro: "squad não existe" }, 404);
      await registrar(`squad removida: ${r.nome}`, { id: Number(p.id) });
      return ok({ ok: true });
    },

    // ---- origens (grupo do GitLab / org do GitHub)
    "POST /config/esteira/origens/previa": async (_u, b) => {
      try {
        const o = validarOrigem(b, defs());
        return ok({ ...o, lida: await prov(o.provedor).lerOrigem(o.tipo, o.caminho) });
      } catch (e) { return erro(e); }
    },
    "POST /config/esteira/squads/:id/origens": async (_u, b, p) => {
      try {
        const o = validarOrigem(b, defs());
        const lida = await prov(o.provedor).lerOrigem(o.tipo, o.caminho);
        const [s] = await q<any>(`SELECT nome FROM atlas.squads WHERE id=$1`, [Number(p.id)]);
        if (!s) return ok({ erro: "squad não existe" }, 404);
        const [dono] = await q<any>(`SELECT s.nome FROM atlas.squad_origens o JOIN atlas.squads s ON s.id=o.squad_id WHERE o.provedor=$1 AND o.caminho=$2`, [o.provedor, o.caminho]);
        if (dono) return ok({ erro: `${o.caminho} já está na squad ${dono.nome}` }, 409);
        await q(`INSERT INTO atlas.squad_origens (squad_id, provedor, tipo, caminho, externo_id, incluir_subgrupos) VALUES ($1,$2,$3,$4,$5,$6)`,
          [Number(p.id), o.provedor, o.tipo, o.caminho, lida.externo_id, o.incluir_subgrupos]);
        await registrar(`squad ${s.nome}: origem ${o.caminho} (${lida.projetos ?? "?"} projetos)`, { squad: Number(p.id), ...o, externo_id: lida.externo_id });
        return ok({ ok: true, lida }, 201);
      } catch (e) { return erro(e); }
    },
    "POST /config/esteira/origens/:id/remover": async (_u, _b, p) => {
      const [r] = await q<any>(`DELETE FROM atlas.squad_origens WHERE id=$1 RETURNING caminho`, [Number(p.id)]);
      if (!r) return ok({ erro: "origem não existe" }, 404);
      await registrar(`origem removida: ${r.caminho}`, { id: Number(p.id) });
      return ok({ ok: true });
    },

    // ---- repositórios com papel
    "POST /config/esteira/repositorios/previa": async (_u, b) => {
      try {
        const r = validarRepositorio({ papel: "outro", descricao: "-", ...b }, defs());
        return ok({ caminho: r.caminho, lido: await prov(r.provedor).lerRepositorio(r.caminho) });
      } catch (e) { return erro(e); }
    },
    "POST /config/esteira/repositorios": async (_u, b) => {
      try {
        const r = validarRepositorio(b, defs());
        const lido = await prov(r.provedor).lerRepositorio(r.caminho);
        const [x] = await q<any>(`INSERT INTO atlas.repositorios (provedor, caminho, externo_id, papel, descricao, ramo_padrao, url, vigiar)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (provedor, caminho) DO NOTHING RETURNING id`,
          [r.provedor, r.caminho, lido.externo_id, r.papel, r.descricao, lido.ramo_padrao, lido.url, r.vigiar]);
        if (!x) return ok({ erro: `${r.caminho} já está cadastrado` }, 409);
        await registrar(`repositório ${r.caminho}: ${PAPEIS[r.papel]}`, { ...r, externo_id: lido.externo_id });
        return ok({ ok: true, id: Number(x.id), lido }, 201);
      } catch (e) { return erro(e); }
    },
    "POST /config/esteira/repositorios/:id": async (_u, b, p) => {
      try {
        const [atual] = await q<any>(`SELECT provedor, caminho FROM atlas.repositorios WHERE id=$1`, [Number(p.id)]);
        if (!atual) return ok({ erro: "repositório não existe" }, 404);
        const r = validarRepositorio({ ...b, provedor: atual.provedor, caminho: atual.caminho }, defs());
        await q(`UPDATE atlas.repositorios SET papel=$2, descricao=$3, vigiar=$4 WHERE id=$1`, [Number(p.id), r.papel, r.descricao, r.vigiar]);
        await registrar(`repositório ${r.caminho}: ${PAPEIS[r.papel]}${r.vigiar ? "" : ", sem vigiar"}`, { id: Number(p.id), ...r });
        return ok({ ok: true });
      } catch (e) { return erro(e); }
    },
    "POST /config/esteira/repositorios/:id/remover": async (_u, _b, p) => {
      const [r] = await q<any>(`DELETE FROM atlas.repositorios WHERE id=$1 RETURNING caminho`, [Number(p.id)]);
      if (!r) return ok({ erro: "repositório não existe" }, 404);
      await registrar(`repositório removido: ${r.caminho}`, { id: Number(p.id) });
      return ok({ ok: true });
    },
  };
}
