/**
 * Ferramentas de configuração do Imediato (plano 7), só no pacote Atlas (a sala de controle). Listar e ler
 * são livres; criar pacote, montar tripulação e criar agente pedem a confirmação do operador num cartão na
 * Ponte, e nada muda sem o sim. Contas e senhas não passam por aqui.
 */
import { join } from "node:path";
import { existsSync, mkdirSync } from "node:fs";
import { execFile } from "node:child_process";
import { pastasComProjeto } from "../core/descoberta-pastas.ts";
import { registrarPacote, ativarPacote, estadoDaAtivacao } from "../core/registrar-pacote.ts";
import { sugerirPacote } from "../core/sugestao.ts";
import { catalogo, adicionarDoCatalogo, gravarAgente, validarAgente, tripulacaoDoPapel, idsDaTripulacao } from "../core/tripulacao.ts";
import { editarPacoteYaml, mcpDesligados, gravarDesligados, mcpLiberados, gravarLiberados, BOARDS } from "../core/pacote-yaml.ts";
import { lerRegistro, novoPacote, validarPastaDoPacote } from "../registro.ts";
import type { PedidoDeMissao } from "../core/pedidos.ts";
import { PAINEIS, PAPEIS, PADRAO } from "../../ui/src/paineis.ts";

type RespostaDaEntrada = { status: number; corpo: any };
/** Abrir missão em outro pacote: o cartão próprio, a entrega pela entrada e o registro na trilha desta missão. */
export interface DepsMissao {
  conferir: (b: { pacote: string; agente: string; modo?: string; pedido: string }) => Promise<RespostaDaEntrada>;
  /** Um pedido igual que a pessoa aprovou há pouco nesta conversa e que não chegou a ser entregue. */
  aprovadaSemEntrega: (p: PedidoDeMissao) => Promise<number | null>;
  confirmar: (resumo: string, p: PedidoDeMissao) => Promise<{ aprovada: boolean; observacao?: string | null; id: number }>;
  entregar: (aprovacao: number) => Promise<RespostaDaEntrada>;
  registrar: (aprovacao: number, p: PedidoDeMissao, r: { id: number; pacote_nome: string; link: string }) => Promise<void>;
  esperar: (ms: number) => Promise<void>;
  agora: () => number;
}

export interface DepsCasa {
  missao?: DepsMissao;
  home: string; cfg: string; registro: string; raizAtlas: string; origem: string;
  systemctl: (a: string[]) => Promise<string>;
  confirmar: (resumo: string, detalhe: string) => Promise<{ aprovada: boolean; observacao?: string | null; conta?: string | null }>;
  /** Grava o papel e a Ponte de uma conta (pela entrada). */
  /** Sem pacote: o papel e a Ponte gerais. Com pacote: só os daquele pacote ("limpar" volta ao geral). */
  salvarPonte?: (conta: string, p: { funcao?: string; ponte?: string[] | null; limpar?: boolean }, pacote?: string) => Promise<void>;
  /** O mise da máquina (instalar gh/glab para o usuário); padrão: execFile, até 3 minutos. */
  mise?: (args: string[]) => Promise<void>;
  /** O papel e a Ponte de quem conversa com o Imediato, no geral ou num pacote. */
  lerPonte?: (pacote?: string) => Promise<{ conta: string; funcao: string | null; ponte: string[] | null; funcao_geral: string | null; do_pacote: boolean } | null>;
  portaLivre?: (n: number) => boolean;
  /** git com argumentos separados (sem shell); padrão: o git da máquina, até 5 minutos. */
  git?: (args: string[]) => Promise<void>;
}

/** Nome e pasta de destino de um clone (~/Projects/<nome>); null para endereço que não é de repositório. Pura. */
export function destinoDoClone(url: string, home: string): { nome: string; pasta: string } | null {
  const u = String(url ?? "").trim();
  const ok = /^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/[A-Za-z0-9._~\/-]+$/.test(u) || /^git@[A-Za-z0-9.-]+:[A-Za-z0-9._~\/-]+$/.test(u) || /^ssh:\/\/[A-Za-z0-9@.-]+(:\d+)?\/[A-Za-z0-9._~\/-]+$/.test(u);
  if (!ok) return null;
  const nome = u.replace(/\/+$/, "").split(/[/:]/).pop()!.replace(/\.git$/, "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(nome)) return null;
  return { nome, pasta: join(home, "Projects", nome) };
}

const gitPadrao = (args: string[]) => new Promise<void>((ok, falhou) =>
  execFile("git", args, { timeout: 5 * 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } }, (e, _o, se) => e ? falhou(new Error(String(se || e.message).trim().split("\n").slice(-2).join(" "))) : ok()));

const negado = (r: { observacao?: string | null }) => `O operador não confirmou${r.observacao ? `: ${r.observacao}` : ""}. Pergunte o que ele prefere.`;

export function acoesDaCasa(d: DepsCasa): Record<string, (a: any) => Promise<string>> {
  const pacote = (id: string) => lerRegistro(d.registro).find((p) => p.id === id);
  return {
    async atlas_pastas() {
      const l = pastasComProjeto(d.home, lerRegistro(d.registro).map((p) => p.pasta), 30, [d.raizAtlas]);
      return l.length ? l.map((p) => `- ${p.nome}: ${p.pasta} (${p.sinais.join(", ")})`).join("\n") : "Nenhuma pasta com projeto encontrada nas pastas de sempre (~, ~/Projects, ~/Work, ~/code, ~/src, ~/dev).";
    },
    async atlas_ler_pasta({ pasta }) {
      const motivo = validarPastaDoPacote(String(pasta ?? ""), lerRegistro(d.registro), { home: d.home, raizAtlas: d.raizAtlas });
      if (motivo) return `Esta pasta não pode virar pacote: ${motivo}.`;
      const s = sugerirPacote(String(pasta));
      return [`Nome sugerido: ${s.nome}`, s.descricao ? `Descrição: ${s.descricao}` : "", s.integracoes.length ? `Integrações (.mcp.json): ${s.integracoes.join(", ")}` : "", s.existente ? "Já tem um .atlas/pacote.yaml (será mantido)." : "", ...s.avisos.map((a) => `Aviso: ${a}`)].filter(Boolean).join("\n");
    },
    async atlas_pacotes() {
      const l = lerRegistro(d.registro);
      return l.map((p) => { const e = estadoDaAtivacao(d.cfg, p.id); return `- ${p.nome} (${p.id}): ${p.pasta} · ${e ? (e.ok === false ? `ativação parou em "${e.passo}": ${e.erro ?? ""}` : e.passo) : "ainda não ativado"} · ${d.origem}/${p.id}/`; }).join("\n") || "Nenhum pacote.";
    },
    async atlas_criar_pacote({ pasta, nome }) {
      const p = String(pasta ?? "");
      const motivo = validarPastaDoPacote(p, lerRegistro(d.registro), { home: d.home, raizAtlas: d.raizAtlas });
      if (motivo) return `Não dá: ${motivo}.`;
      const s = sugerirPacote(p), n = String(nome ?? "").trim() || s.nome;
      const r = await d.confirmar(`Criar o pacote ${n} em ${p}?`, `O Atlas cria o pacote "${n}" para a pasta ${p}: um banco e serviços próprios, e o arquivo .atlas/pacote.yaml na pasta (se ainda não existir). Abre em ${d.origem}/${novoPacote(lerRegistro(d.registro), { nome: n, pasta: p }, d.portaLivre).id}/.`);
      if (!r.aprovada) return negado(r);
      const novo = registrarPacote({ registro: d.registro, home: d.home, raizAtlas: d.raizAtlas, pasta: p, nome: n, portaLivre: d.portaLivre });
      await ativarPacote(novo.id, d.systemctl);
      return `Pacote ${novo.nome} (${novo.id}) criado; a ativação começou (banco e serviços). Acompanhe com atlas_pacotes; quando estiver "no ar", o endereço é ${d.origem}/${novo.id}/.`;
    },
    async atlas_clonar_repositorio({ url }) {
      const alvo = destinoDoClone(String(url ?? ""), d.home);
      if (!alvo) return "Esse endereço não parece de um repositório git (use https://… ou git@…:…).";
      if (existsSync(alvo.pasta)) return `Já existe ${alvo.pasta}. Se for o mesmo projeto, crie o pacote direto para essa pasta (atlas_criar_pacote).`;
      const r = await d.confirmar(`Clonar ${url} em ${alvo.pasta}?`, `O Atlas roda "git clone" com as credenciais de git que você já tem nesta máquina (chave SSH ou login do git) e grava o projeto em ${alvo.pasta}.`);
      if (!r.aprovada) return negado(r);
      mkdirSync(join(d.home, "Projects"), { recursive: true });
      try { await (d.git ?? gitPadrao)(["clone", "--", String(url).trim(), alvo.pasta]); }
      catch (e: any) { return `O clone falhou: ${e?.message ?? e}. Se o repositório for privado, confira o acesso (chave SSH ou login) com um "git clone" no terminal.`; }
      return `Clonado em ${alvo.pasta}. Para trabalhar nele com os agentes, crie o pacote (atlas_criar_pacote com pasta ${alvo.pasta}).`;
    },
    async atlas_montar_ponte({ papel, paineis, pacote: idPacote, voltar_ao_geral }) {
      const noPacote = idPacote ? String(idPacote) : null;
      if (noPacote && !pacote(noPacote)) return `O pacote ${noPacote} não existe. Veja atlas_pacotes.`;
      if (!d.salvarPonte) return "Não consigo gravar a tela inicial nesta instalação (sem a entrada).";
      if (voltar_ao_geral) {
        if (!noPacote) return "Diga de qual pacote: voltar ao geral vale para um pacote.";
        const r = await d.confirmar(`Voltar ao seu papel geral no pacote ${noPacote}?`, "A tela inicial deste pacote volta a seguir o papel que você escolheu nas boas-vindas.");
        if (!r.aprovada) return negado(r);
        if (!r.conta) return "Não sei de que conta é esta tela inicial (a confirmação veio sem conta).";
        await d.salvarPonte(r.conta, { limpar: true }, noPacote);
        return `Pronto: no pacote ${noPacote}, vale de novo o seu papel geral. Basta recarregar a página dele.`;
      }
      if (papel !== undefined && !PAPEIS.some((p) => p.id === papel)) return `Esse papel não existe. Os papéis são: ${PAPEIS.map((p) => `${p.id} (${p.nome})`).join(", ")}.`;
      const lista = Array.isArray(paineis) ? paineis.map(String) : undefined;
      const fora = (lista ?? []).filter((id) => !PAINEIS.some((p) => p.id === id));
      if (fora.length) return `Painéis que não existem: ${fora.join(", ")}. Os painéis são: ${PAINEIS.map((p) => `${p.id} (${p.nome})`).join(", ")}.`;
      const nomes = (lista ?? PADRAO[papel ?? "outro"]).map((id) => PAINEIS.find((p) => p.id === id)?.nome ?? id);
      const onde = noPacote ? ` no pacote ${noPacote}` : "";
      const vale = noPacote ? "Vale só neste pacote; nos outros, continua o seu papel geral." : "Vale em todos os pacotes onde você não escolheu outro papel; em cada um, só aparece o painel que tem fonte ali.";
      const r = await d.confirmar(`Montar a sua tela inicial${onde}${papel ? ` como ${PAPEIS.find((p) => p.id === papel)!.nome}` : ""}?`, `Painéis, em ordem: ${nomes.join(", ")}. ${vale}`);
      if (!r.aprovada) return negado(r);
      if (!r.conta) return "Não sei de que conta é esta tela inicial (a confirmação veio sem conta).";
      await d.salvarPonte(r.conta, { ...(papel ? { funcao: papel } : {}), ponte: lista ?? null }, noPacote ?? undefined);
      if (noPacote && papel) {
        const p = pacote(noPacote)!;
        const cat = catalogo(p.pasta), sug = tripulacaoDoPapel(papel, cat), falta = sug.filter((id) => !cat.find((a) => a.id === id)?.ja);
        const nomePapel = PAPEIS.find((x) => x.id === papel)!.nome;
        const equipe = sug.length ? ` Equipe de agentes de ${nomePapel} (você lidera): ${sug.join(", ")}; ${falta.length ? `falta: ${falta.join(", ")}. Ofereça montar com atlas_montar_tripulacao (só acrescenta; ninguém sai).` : "o pacote já tem todos."}` : "";
        return `Tela inicial de ${r.conta} no pacote ${noPacote} montada: ${nomes.join(", ")}. Basta recarregar a página dele.${equipe}`;
      }
      return noPacote ? `Tela inicial de ${r.conta} no pacote ${noPacote} montada: ${nomes.join(", ")}. Basta recarregar a página dele.`
        : `Tela inicial montada para ${r.conta}: ${nomes.join(", ")}. Basta recarregar a página de qualquer pacote.`;
    },
    async atlas_integracoes({ pacote: id } = {} as any) {
      const p = pacote(String(id ?? ""));
      if (!p) return `O pacote ${id} não existe. Veja atlas_pacotes.`;
      const { cliDoPacote, mcpsDoPacote, fontesDeMcp, origemDoMcp, candidatosDoBoard, boardEfetivo } = await import("../core/integracoes.ts");
      const { ambienteDaIA } = await import("../core/motores/ambiente.ts");
      const { mcpDoProjeto } = await import("../core/motores/claude.ts");
      const { boardEscolhido, lerPacoteYaml } = await import("../core/pacote-yaml.ts");
      let env: Record<string, string>; try { env = ambienteDaIA(p.pasta, {}); } catch (e: any) { return `O ambiente do pacote não carregou: ${e.message}`; }
      const r = await cliDoPacote(p.pasta, env);
      const f = fontesDeMcp(p.pasta), temChamados = !!lerPacoteYaml(p.pasta)?.chamados, esc = boardEscolhido(p.pasta);
      const m = await mcpsDoPacote(p.pasta, env, mcpDoProjeto(p.pasta));
      const off = new Set(mcpDesligados(p.pasta));
      return [
        `Repositório: ${r.provedor ? `${r.provedor} (${r.url}); ${r.cli}: ${r.estado}${r.como ? `; próximo passo: ${r.como}` : ""}` : r.como}.`,
        `Board: ${esc ? `escolhido ${esc}` : `sem escolha, vale ${boardEfetivo(null, { provedor: r.provedor, temChamados })}`}; candidatos: ${candidatosDoBoard({ provedor: r.provedor, temChamados, mcps: [...f.usuario, ...f.local, ...f.projeto] }).join(", ")}.`,
        `MCPs que as missões do pacote recebem (os do projeto, .mcp.json, mais o do Atlas)${m.verificado ? "" : " (não verificado)"}:`,
        ...(m.itens.length ? m.itens.map((x) => `- ${x.nome} [${x.estado}]${off.has(x.nome) ? " DESLIGADO neste pacote" : ""}`) : ["- nenhum além do Atlas"]),
        `Do Claude Code da pessoa (não entram nas missões do Atlas): ${[...new Set([...f.usuario, ...f.local])].join(", ") || "nenhum"}.`,
      ].join("\n");
    },
    async atlas_instalar_cli({ cli } = {} as any) {
      if (cli !== "gh" && cli !== "glab") return "Instalo só gh ou glab (os CLIs do GitHub e do GitLab).";
      const r = await d.confirmar(`Instalar o ${cli} para o seu usuário?`, `Roda: mise use -g ${cli}@latest (na sua pasta pessoal, sem sudo). O login continua sendo seu, no terminal.`);
      if (!r.aprovada) return negado(r);
      const mise = d.mise ?? ((args: string[]) => new Promise<void>((ok, falha) => execFile("mise", args, { timeout: 180000 }, (e, _o, err) => (e ? falha(new Error(String(err || e.message).trim().split("\n").pop())) : ok()))));
      try { await mise(["use", "-g", `${cli}@latest`]); } catch (e: any) { return `Não deu para instalar pelo mise: ${e.message}. Instale pelo site oficial do ${cli === "gh" ? "GitHub CLI" : "GitLab CLI"}.`; }
      return `${cli} instalado. Agora o login é seu, no terminal: ${cli === "gh" ? "gh auth login" : "glab auth login --hostname <o host do GitLab>"}. Depois, "verificar de novo" na aba Integrações.`;
    },
    async atlas_definir_board({ pacote: id, tipo } = {} as any) {
      const p = pacote(String(id ?? ""));
      if (!p) return `O pacote ${id} não existe. Veja atlas_pacotes.`;
      if (!(BOARDS as readonly string[]).includes(String(tipo))) return `board desconhecido; use ${BOARDS.join(", ")}.`;
      const r = await d.confirmar(`Definir o board de ${p.nome} como ${tipo}?`, `Grava board.tipo: ${tipo} em ${p.pasta}/.atlas/pacote.yaml (os comentários do arquivo ficam).`);
      if (!r.aprovada) return negado(r);
      editarPacoteYaml(p.pasta, (doc) => doc.setIn(["board", "tipo"], String(tipo)));
      return `Board de ${p.nome}: ${tipo}.`;
    },
    async atlas_desligar_mcp({ pacote: id, nome, desligado } = {} as any) {
      const p = pacote(String(id ?? ""));
      if (!p) return `O pacote ${id} não existe. Veja atlas_pacotes.`;
      const n = String(nome ?? "").trim();
      if (!n) return "Diga o nome do MCP (veja atlas_integracoes).";
      if (n === "atlas") return "O MCP do Atlas não pode ser desligado: é por ele que o agente pede permissão e fala com a interface do Atlas.";
      const r = await d.confirmar(`${desligado ? "Desligar" : "Religar"} o MCP ${n} no pacote ${p.nome}?`, desligado ? "As missões deste pacote deixam de carregar esse MCP do projeto. Nos outros pacotes e fora do Atlas, nada muda." : "Os agentes deste pacote voltam a poder usar as ferramentas dele.");
      if (!r.aprovada) return negado(r);
      const atuais = new Set(mcpDesligados(p.pasta));
      if (desligado) atuais.add(n); else atuais.delete(n);
      gravarDesligados(p.pasta, [...atuais]);
      return `MCP ${n} ${desligado ? "desligado" : "religado"} no pacote ${p.nome}. Vale a partir da próxima missão.`;
    },
    async atlas_liberar_mcp({ pacote: id, nome, liberado } = {} as any) {
      const p = pacote(String(id ?? ""));
      if (!p) return `O pacote ${id} não existe. Veja atlas_pacotes.`;
      const n = String(nome ?? "").trim();
      const { configsDoUsuario } = await import("../core/integracoes.ts");
      if (liberado && !configsDoUsuario(p.pasta, d.home)[n]) return `O MCP ${n} não está no seu Claude Code (usuário ou local desta pasta). Os conectores do claude.ai (Gmail, Drive...) não dá para liberar: são da conta, sem configuração local.`;
      const r = await d.confirmar(`${liberado ? "Liberar" : "Tirar"} o MCP ${n} ${liberado ? "para" : "de"} as missões do pacote ${p.nome}?`, liberado ? "O Atlas repassa a configuração desse MCP do seu Claude Code às missões deste pacote. Nos outros pacotes, nada muda." : "As missões deste pacote deixam de receber esse MCP do seu Claude Code.");
      if (!r.aprovada) return negado(r);
      const atuais = new Set(mcpLiberados(p.pasta));
      if (liberado) atuais.add(n); else atuais.delete(n);
      gravarLiberados(p.pasta, [...atuais]);
      return `MCP ${n} ${liberado ? "liberado para" : "tirado de"} as missões do pacote ${p.nome}. Vale a partir da próxima missão.`;
    },
    async atlas_minha_ponte({ pacote: idPacote } = {} as any) {
      const noPacote = idPacote ? String(idPacote) : null;
      const p = noPacote ? pacote(noPacote) : null;
      if (noPacote && !p) return `O pacote ${noPacote} não existe. Veja atlas_pacotes.`;
      if (!d.lerPonte) return "Não consigo ler a tela inicial nesta instalação (sem a entrada).";
      const e = await d.lerPonte(noPacote ?? undefined);
      if (!e) return "Não sei quem está conversando comigo (a missão não tem conta).";
      const nome = (id: string | null) => PAPEIS.find((x) => x.id === id)?.nome ?? "nenhum escolhido";
      const linhas = [`${e.conta}: papel geral: ${nome(e.funcao_geral)}.`];
      if (p) {
        linhas.push(`- no pacote ${p.id}: ${nome(e.funcao)} (${e.do_pacote ? "escolhido para este pacote" : "segue o papel geral"}).`);
        linhas.push(`- painéis: ${e.ponte?.length ? e.ponte.join(", ") : `o padrão de ${nome(e.funcao)}`}.`);
        let trip: string[] = [];
        try { trip = idsDaTripulacao(p.pasta); } catch { /* sem tripulação */ }
        linhas.push(`- equipe de agentes: ${trip.length ? trip.join(", ") : "ninguém ainda"}.`);
      }
      return linhas.join("\n");
    },
    async atlas_catalogo({ papel } = {} as any) {
      const todos = catalogo(join(d.cfg, "nenhum"));
      const lista = papel ? todos.filter((a) => a.papeis.includes(String(papel))) : todos;
      if (!lista.length) return `Nenhum agente do catálogo serve ao papel ${papel}.`;
      return lista.map((a) => `- ${a.id}: ${a.nome}, ${a.cargo}. ${a.descricao} (no máximo: ${a.autonomia_max}; papéis: ${a.papeis.join(", ") || "nenhum"}${a.trabalho === "copia" ? "; trabalha numa cópia de trabalho própria e entrega MR" : ""})`).join("\n");
    },
    async atlas_montar_tripulacao({ pacote: id, agentes }) {
      const p = pacote(String(id ?? ""));
      if (!p) return `O pacote ${id} não existe. Veja atlas_pacotes.`;
      const ids = (Array.isArray(agentes) ? agentes : []).map(String);
      const r = await d.confirmar(`Pôr ${ids.join(", ")} na equipe de agentes de ${p.nome}?`, `Agentes do catálogo copiados para ${p.pasta}/.atlas/agentes (os que já existirem ficam como estão).`);
      if (!r.aprovada) return negado(r);
      const feitos = adicionarDoCatalogo(p.pasta, ids);
      return feitos.length ? `Na equipe de agentes de ${p.nome}: ${feitos.join(", ")}. Eles aparecem no topo da tela inicial de ${d.origem}/${p.id}/.` : "Nenhum agente novo (já estavam na equipe ou não existem no catálogo).";
    },
    async atlas_abrir_missao({ pacote: id, agente, pedido, modo } = {} as any) {
      const m = d.missao;
      if (!m) return "Não consigo abrir missão nesta instalação (sem a entrada). A pessoa pode abrir pela tela do pacote.";
      const c = await m.conferir({ pacote: String(id ?? ""), agente: String(agente ?? ""), ...(modo ? { modo: String(modo) } : {}), pedido: String(pedido ?? "") });
      if (c.status !== 200) return `Não dá: ${c.corpo?.erro ?? "a entrada do Atlas não respondeu"}.`;
      const p = c.corpo as PedidoDeMissao;
      let aprovacao = await m.aprovadaSemEntrega(p);
      if (!aprovacao) {
        const r = await m.confirmar(`Abrir uma missão no pacote ${p.pacote_nome} (${p.pacote}) para ${p.agente_nome} (@${p.agente})?`, p);
        if (!r.aprovada) return negado(r);
        aprovacao = r.id;
      }
      // O destino pode estar reiniciando: repetir com a mesma aprovação nunca abre duas missões.
      const fim = m.agora() + 60_000;
      let e = await m.entregar(aprovacao);
      while (e.corpo?.tentar && m.agora() < fim) { await m.esperar(5000); e = await m.entregar(aprovacao); }
      if (e.corpo?.tentar) return `A pessoa aprovou, mas ${e.corpo.erro}. Nada foi aberto que eu saiba. Chame de novo com os mesmos dados em até 30 minutos: vale a mesma aprovação, sem outro cartão.`;
      if (e.status !== 201) return `A pessoa aprovou, mas não deu para abrir: ${e.corpo?.erro ?? "a entrada do Atlas não respondeu"}.`;
      await m.registrar(aprovacao, p, e.corpo);
      return `Missão ${e.corpo.id} aberta em ${e.corpo.pacote_nome}: ${e.corpo.link}. Passe o link à pessoa: o andamento e o resultado ficam na tela daquele pacote, e você não os lê daqui.`;
    },
    async atlas_criar_agente(a) {
      const p = pacote(String(a?.pacote ?? ""));
      if (!p) return `O pacote ${a?.pacote} não existe. Veja atlas_pacotes.`;
      const dados = { id: String(a.id ?? ""), nome: String(a.nome ?? ""), cargo: a.cargo, descricao: a.descricao, cor: a.cor, autonomia_max: a.autonomia_max, instrucoes: a.instrucoes };
      const motivo = validarAgente(dados); if (motivo) return `Não dá: ${motivo}.`;
      const r = await d.confirmar(`Criar o agente ${dados.nome} (@${dados.id}) em ${p.nome}?`, `Cargo: ${dados.cargo ?? "-"}\nPara que serve: ${dados.descricao ?? "-"}\nInstruções:\n${String(dados.instrucoes ?? "").slice(0, 2000)}`);
      if (!r.aprovada) return negado(r);
      gravarAgente(p.pasta, dados);
      return `Agente ${dados.nome} (@${dados.id}) criado em ${p.nome}.`;
    },
  };
}
