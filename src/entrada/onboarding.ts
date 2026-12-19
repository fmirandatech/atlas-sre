/**
 * Primeiro acesso guiado (plano 7), na entrada e só para o administrador:
 *  - conecte o seu agente: detectar, colar a chave, testar, pular;
 *  - com a conexão testada, a missão de boas-vindas do Imediato no pacote Atlas (uma vez só);
 *  - sem IA: as pastas com projeto e "criar pacote" direto, com a ativação acompanhada.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { request } from "node:http";
import type { PacoteDoRegistro } from "../registro.ts";
import type { Conta } from "./contas.ts";
import { detectarAgente, marcarAgente, salvarChave, testarConexao } from "./agente.ts";
import { fraseDaInstalacao } from "../temas/agente-casa.ts";
import { registrarPacote, ativarPacote, estadoDaAtivacao } from "../core/registrar-pacote.ts";

export interface DepsOnboarding {
  home: string; cfg: string; registro: string; raizAtlas: string; origem: string;
  lerRegistro: () => PacoteDoRegistro[];
  segredo: (id: string) => string | null;
  systemctl: (a: string[]) => Promise<string>;
}
type Json = (res: ServerResponse, status: number, corpo: unknown) => void;

const PEDIDO_BOAS_VINDAS = "Primeira conversa: o operador acabou de instalar o Atlas e conectar o agente. Faça a recepção, nesta ordem e em poucas linhas: 1) boas-vindas calorosas e quem você é; 2) o que é o Atlas, em duas ou três frases (o lugar de onde ele comanda agentes de IA que trabalham nos projetos dele, com equipes de agentes, missões, permissões na tela e trilha de tudo); 3) o que é um pacote (o espaço de trabalho de um projeto: uma pasta, com os agentes, as missões e as credenciais dele, isolado dos outros); 4) como se cria um pacote, em dois caminhos curtos e com um exemplo de frase para cada: uma pasta de projeto que já existe nesta máquina (ele diz o caminho, por exemplo \"cria um pacote para ~/Projects/minha-api\") ou um repositório do GitHub/GitLab (ele manda o endereço e você clona em ~/Projects/<nome>); diga que nos dois casos nada muda sem um cartão de confirmação na tela. Não procure pastas na máquina e não chame nenhuma ferramenta nesta resposta. Termine perguntando qual projeto ele quer trazer primeiro.";

/** Missão de boas-vindas no pacote Atlas, pelo core dele (com o segredo da entrada). */
function despacharBoasVindas(d: DepsOnboarding, conta: Conta): Promise<number | null> {
  const casa = d.lerRegistro().find((r) => r.id === "atlas");
  const segredo = casa ? d.segredo("atlas") : null;
  if (!casa || !segredo) return Promise.resolve(null);
  const corpo = JSON.stringify({ pedido: PEDIDO_BOAS_VINDAS, agente: "imediato", autonomia: "propoe", titulo: fraseDaInstalacao("agente.casa.boas-vindas"), origem: "boas-vindas" });
  return new Promise((ok) => {
    const r = request({ host: "127.0.0.1", port: casa.porta_core, method: "POST", path: "/missoes",
      headers: { "content-type": "application/json", origin: d.origem, host: `127.0.0.1:${casa.porta_core}`, "x-atlas-entrada": segredo, "x-atlas-conta": conta.nome } }, (res) => {
      let t = ""; res.on("data", (c) => (t += c)); res.on("end", () => { try { ok(Number(JSON.parse(t).id) || null); } catch { ok(null); } });
    });
    r.on("error", () => ok(null)); r.end(corpo);
  });
}

/** Para onde o administrador vai ao entrar: o passo que falta do primeiro acesso, ou null. */
export function destinoDoPrimeiroAcesso(d: DepsOnboarding, conta: Conta): string | null {
  if (conta.papel !== "admin") return null;
  const a = detectarAgente(d.home, d.cfg);
  if (!a.pronto && !a.estado.pulado) return "/entrada/boas-vindas";
  return null;
}

export function criarOnboarding(d: DepsOnboarding) {
  return async function atender(req: IncomingMessage, res: ServerResponse, url: URL, conta: Conta, json: Json, lerJson: (r: IncomingMessage) => Promise<any>): Promise<boolean> {
    const r = url.pathname, m = req.method;
    const admin = () => { if (conta.papel !== "admin") { json(res, 403, { erro: "o primeiro acesso é do administrador" }); return false; } return true; };
    if (m === "GET" && r === "/entrada/agente") {
      if (!admin()) return true;
      const a = detectarAgente(d.home, d.cfg);
      json(res, 200, { ...a, boas_vindas: a.estado.boas_vindas ? `/atlas/#missao-${a.estado.boas_vindas}` : null });
      return true;
    }
    if (m === "POST" && r === "/entrada/agente/chave") {
      if (!admin()) return true;
      try { salvarChave(d.cfg, String((await lerJson(req)).chave ?? "")); json(res, 200, { ok: true }); }
      catch (e: any) { json(res, 400, { erro: e.message }); }
      return true;
    }
    if (m === "POST" && r === "/entrada/agente/testar") {
      if (!admin()) return true;
      const t = await testarConexao(d.home, d.cfg);
      if (!t.ok) { json(res, 200, t); return true; }
      let estado = marcarAgente(d.cfg, { via: "claude", testado_em: new Date().toISOString(), pulado: false });
      if (!estado.boas_vindas) { const id = await despacharBoasVindas(d, conta); if (id) estado = marcarAgente(d.cfg, { boas_vindas: id }); }
      json(res, 200, { ...t, destino: estado.boas_vindas ? `/atlas/#missao-${estado.boas_vindas}` : "/atlas/" });
      return true;
    }
    if (m === "POST" && r === "/entrada/agente/pular") {
      if (!admin()) return true;
      marcarAgente(d.cfg, { pulado: true }); json(res, 200, { ok: true, destino: "/atlas/" });
      return true;
    }
    if (m === "POST" && r === "/entrada/pacotes") {
      if (!admin()) return true;
      try {
        const b = await lerJson(req);
        const p = registrarPacote({ registro: d.registro, home: d.home, raizAtlas: d.raizAtlas, pasta: String(b.pasta ?? ""), nome: b.nome, id: b.id });
        await ativarPacote(p.id, d.systemctl);
        json(res, 201, { pacote: { id: p.id, nome: p.nome }, destino: `/${p.id}/` });
      } catch (e: any) { json(res, 400, { erro: e.message }); }
      return true;
    }
    const est = r.match(/^\/entrada\/pacotes\/([a-z0-9][a-z0-9-]{0,40})\/estado$/);
    if (m === "GET" && est) {
      if (!admin()) return true;
      json(res, 200, { estado: estadoDaAtivacao(d.cfg, est[1]) });
      return true;
    }
    return false;
  };
}
