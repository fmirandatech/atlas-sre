/**
 * Rotas da aba Integrações (plano 11): repositório e CLI, board, MCPs (com desligar por pacote).
 * Só nomes, hosts e estados; nada de token ou variável de ambiente.
 */
import type { RotaCore } from "./pacote.ts";
import { pastaDaMissao, ambienteDaIA } from "./motores/ambiente.ts";
import { mcpDoProjeto } from "./motores/claude.ts";
import { sessaoDoLogin, usarCacheDeMcps, verificandoMcps, cliDoPacote, mcpsDoPacote, mcpsProntos, listaProvisoria, esquecerMcps, liberadosDoPacote, configsDoUsuario, fontesDeMcp, origemDoMcp, alvosDeMcp, prefixoDoMcp, candidatosDoBoard, boardEfetivo } from "./integracoes.ts";
import { editarPacoteYaml, lerPacoteYaml, mcpDesligados, boardEscolhido, gravarDesligados, mcpLiberados, gravarLiberados, BOARDS } from "./pacote-yaml.ts";

const ok = (corpo: unknown, status = 200) => ({ status, corpo });

export function rotasIntegracoes(): Record<string, RotaCore> {
  const env = (p: string) => { try { return ambienteDaIA(p, {}); } catch { return { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" }; } };
  const board = (p: string, provedor: string | null) => {
    const f = fontesDeMcp(p), temChamados = !!lerPacoteYaml(p)?.chamados;
    const escolhido = boardEscolhido(p);
    return { escolhido, efetivo: boardEfetivo(escolhido, { provedor, temChamados }), candidatos: candidatosDoBoard({ provedor, temChamados, mcps: [...f.usuario, ...f.local, ...f.projeto] }) };
  };
  return {
    "GET /integracoes": async () => {
      const p = pastaDaMissao();
      const repositorio = await cliDoPacote(p, env(p));
      const { configAssumir, rotuloDoModo } = await import("./assumir.ts");
      return ok({ pasta: p, repositorio, board: board(p, repositorio.provedor), terminal: { modo: configAssumir().modo, rotulo: rotuloDoModo() } });
    },
    "GET /integracoes/mcps": async (u) => {
      const p = pastaDaMissao();
      const liberados = liberadosDoPacote(p, mcpLiberados(p));
      const servidores = { ...liberados, ...mcpDoProjeto(p) };
      // A verificação leva alguns segundos: começa (ou segue) por trás e a tela recebe já a lista dos arquivos, como "conectando".
      const atualizar = u.searchParams.get("atualizar") === "1";
      const guardado = mcpsProntos(p);
      const pronto = usarCacheDeMcps({ atualizar, emCurso: verificandoMcps(p), temCache: !!guardado }) ? guardado : null;
      const verificando = mcpsDoPacote(p, env(p), servidores, atualizar);
      const r: any = pronto ?? await Promise.race([verificando, new Promise((ok) => setTimeout(() => ok(listaProvisoria(Object.keys(servidores))), 1500))]);
      const f = fontesDeMcp(p), alvos = alvosDeMcp(p), off = new Set(mcpDesligados(p));
      const recebem = new Set(r.itens.map((m) => m.nome));
      // As missões rodam em modo estrito: recebem só o do Atlas, os do projeto (.mcp.json) e os que a pessoa liberou para o pacote.
      const fora = [...new Set([...f.usuario, ...f.local])].filter((n) => !recebem.has(n) && !liberados[n]).map((nome) => ({ nome, origem: origemDoMcp(nome, f), alvo: alvos[nome] ?? "", liberavel: true }));
      return ok({ verificado: r.verificado, verificando: !!r.verificando, itens: r.itens.map((m: any) => ({ ...m, origem: liberados[m.nome] && !f.projeto.includes(m.nome) ? "liberado do seu Claude Code" : "projeto", liberado: !!liberados[m.nome] && !f.projeto.includes(m.nome), alvo: alvos[m.nome] ?? "", prefixo: prefixoDoMcp(m.nome), desligado: off.has(m.nome) })), fora });
    },
    "POST /integracoes/mcp/liberar": async (_u, b) => {
      const p = pastaDaMissao(), nome = String(b?.nome ?? "").trim();
      if (b?.liberado === true && !configsDoUsuario(p)[nome]) return ok({ erro: "esse MCP não está no seu Claude Code (usuário ou local desta pasta); conectores do claude.ai não dá para liberar" }, 400);
      const atuais = new Set(mcpLiberados(p));
      if (b?.liberado === true) atuais.add(nome); else atuais.delete(nome);
      gravarLiberados(p, [...atuais]);
      esquecerMcps(p);
      return ok({ ok: true, liberados: [...atuais].sort() });
    },
    "POST /integracoes/mcp": async (_u, b) => {
      const nome = String(b?.nome ?? "").trim();
      if (!nome || nome.length > 120) return ok({ erro: "nome de MCP inválido" }, 400);
      if (nome === "atlas") return ok({ erro: "o MCP do Atlas não pode ser desligado: é por ele que o agente pede permissão e fala com a interface do Atlas" }, 400);
      const p = pastaDaMissao(), atuais = new Set(mcpDesligados(p));
      if (b?.desligado === true) atuais.add(nome); else atuais.delete(nome);
      gravarDesligados(p, [...atuais]);
      return ok({ ok: true, desligados: [...atuais].sort() });
    },
    "POST /integracoes/board": async (_u, b) => {
      const tipo = String(b?.tipo ?? "");
      if (!(BOARDS as readonly string[]).includes(tipo)) return ok({ erro: `board desconhecido; use ${BOARDS.join(", ")}` }, 400);
      editarPacoteYaml(pastaDaMissao(), (d) => d.setIn(["board", "tipo"], tipo));
      return ok({ ok: true, tipo });
    },
    // Abre o terminal configurado (Configuração › Atlas) no claude da pasta do pacote, para o login dos MCPs (/mcp).
    "POST /integracoes/terminal": async () => {
      const { assumir } = await import("./assumir.ts");
      try { return ok(await assumir(sessaoDoLogin(pastaDaMissao()))); } catch (e: any) { return ok({ erro: String(e?.message ?? e).slice(0, 300) }, 400); }
    },
    "POST /integracoes/verificar": async () => { esquecerMcps(pastaDaMissao()); return ok({ ok: true }); },
  };
}
