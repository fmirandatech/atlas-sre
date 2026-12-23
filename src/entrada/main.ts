/**
 * Partida do atlas-entrada: banco próprio (atlas_entrada), segredos dos pacotes atrás da entrada,
 * aviso de primeiro acesso enquanto não há conta, e o servidor (padrão 127.0.0.1:8780).
 * Configuração: ~/.config/atlas/entrada.env (ATLAS_ENTRADA_ORIGEM, ATLAS_ENTRADA_ENDERECO, ATLAS_ENTRADA_PORTA,
 * ATLAS_ENTRADA_PROXY_CONFIAVEL, ATLAS_ENTRADA_ORIGENS_EXTRAS) e ~/.config/atlas/secrets-entrada.env (usuário e senha do banco da entrada).
 */
import { armazemDoBanco } from "./armazem.ts";
import { lerRegistro } from "../registro.ts";
import * as c from "./contas.ts";
import { abrirBanco } from "./banco.ts";
import { segredoDoPacote } from "./segredo.ts";
import { encerrarNosSinais } from "../encerrar.ts";
import { criarEntrada, enderecosDaEntrada, origensExtras, type Armazem } from "./server.ts";
import { createServer } from "node:http";

const ORIGEM = (process.env.ATLAS_ENTRADA_ORIGEM || "http://localhost:8780").replace(/\/+$/, "");
const ENDERECO = process.env.ATLAS_ENTRADA_ENDERECO || "127.0.0.1";
const PORTA = Number(process.env.ATLAS_ENTRADA_PORTA || 8780);
const PROXY = process.env.ATLAS_ENTRADA_PROXY_CONFIAVEL ?? "";   // "1", endereços ou faixas do proxy (issue #19)
const EXTRAS = origensExtras(process.env.ATLAS_ENTRADA_ORIGENS_EXTRAS);

const avisoProxy = c.avisoDoProxy(ENDERECO, PROXY);
if (avisoProxy) console.warn(avisoProxy);

const { q, fechar } = await abrirBanco();

// Registro relido a cada pedido (barato; o admin registra pacote sem reiniciar a entrada). Erro = lista vazia, com log.
let ultimoErro = "";
const registro = () => {
  try { const r = lerRegistro(); ultimoErro = ""; return r; }
  catch (e: any) { if (e.message !== ultimoErro) console.error(`registro de pacotes: ${e.message}`); ultimoErro = e.message; return []; }
};
for (const p of registro()) if (p.atras_da_entrada) segredoDoPacote(p.id, true);

if (!(await c.haContas(q))) {
  const pelaTela = ["127.0.0.1", "::1", "localhost"].includes(ENDERECO) && !c.proxiesConfiaveis(PROXY) && !ORIGEM.startsWith("https://");
  console.log(pelaTela
    ? `primeiro acesso: abra ${ORIGEM}/ e defina o nome e a senha do administrador`
    : "primeiro acesso: defina o administrador no servidor com ./criar-admin.sh, na pasta do Atlas (a tela não cria administrador fora da máquina)");
}

const armazem: Armazem = armazemDoBanco(q, c);

const { criarOnboarding, destinoDoPrimeiroAcesso } = await import("./onboarding.ts");
const { homedir } = await import("node:os");
const { execFile } = await import("node:child_process");
const { CAMINHO_REGISTRO } = await import("../registro.ts");
const { config: cfgAtlas } = await import("../config.ts");
const depsOnb = {
  home: homedir(), cfg: process.env.ATLAS_SEGREDOS_DIR || `${homedir()}/.config/atlas`, registro: CAMINHO_REGISTRO, raizAtlas: cfgAtlas.root, origem: ORIGEM,
  lerRegistro: registro, segredo: (id: string) => segredoDoPacote(id, true),
  systemctl: (a: string[]) => new Promise<string>((ok, erro) => execFile("systemctl", ["--user", ...a], { timeout: 15000 }, (e, so) => e ? erro(e) : ok(String(so)))),
};
const onboarding = { atender: criarOnboarding(depsOnb), destino: (c: any) => destinoDoPrimeiroAcesso(depsOnb, c) };

// As páginas de login e de boas-vindas vestem o tema padrão da instalação (relido a cada página: barato).
const { temaDaInstalacao } = await import("../temas/servidor.ts");
const { lerTemaDaInstalacao } = await import("../config.ts");
// Só o tema da instalação: embutido não lê pasta nenhuma; tema do usuário lê só a pasta dele, com cache.
const temaDasPaginas = () => temaDaInstalacao(lerTemaDaInstalacao());

const t = await import("./terminais.ts");
const terminais = {
  criarConexao: (nome: unknown, ip: string) => t.criarConexao(q, nome, ip), confirmarConexao: (conta: string, codigo: unknown) => t.confirmarConexao(q, conta, codigo),
  verConexao: (codigo: unknown) => t.verConexao(q, codigo), trocar: (troca: unknown) => t.trocar(q, troca), contaDaChave: (chave: unknown) => t.contaDaChave(q, chave),
  listarTerminais: (conta: string) => t.listarTerminais(q, conta), revogarTerminal: (conta: string, id: number) => t.revogarTerminal(q, conta, id), revogarChave: (chave: unknown) => t.revogarChave(q, chave),
};

// New versions (issue #53): one question to GitHub a day at most; the round only looks at the clock and the database.
const { criarAtualizacao, guardaDoBanco } = await import("./atualizacao.ts");
const { readFileSync } = await import("node:fs");
const { SERVICO, estadoAtual, pedir } = await import("../atualizar/pedido.ts");
const VERSAO = String(JSON.parse(readFileSync(`${cfgAtlas.root}/package.json`, "utf8")).version);
const servico = {
  andamento: () => estadoAtual(homedir(), depsOnb.systemctl), pedir: (p: Parameters<typeof pedir>[2]) => pedir(homedir(), VERSAO, p, depsOnb.systemctl),
  cancelar: async () => { await depsOnb.systemctl(["stop", "--no-block", SERVICO]); },
};
const atualizacao = criarAtualizacao({ versao: VERSAO, servico, raiz: cfgAtlas.root, guarda: guardaDoBanco(q) });
const rodadaDeVersao = () => atualizacao.rodada().catch((e) => console.error(`busca de versão nova: ${e.message}`));
void rodadaDeVersao();
setInterval(rodadaDeVersao, 15 * 60_000).unref();

const server = criarEntrada({ onboarding, atualizacao, temaDasPaginas, terminais,
  armazem, registro, origem: ORIGEM, proxyConfiavel: PROXY, endereco: ENDERECO, porta: PORTA, extras: EXTRAS,
  segredo: (id) => { const p = registro().find((r) => r.id === id); return p?.atras_da_entrada ? segredoDoPacote(id, true) : segredoDoPacote(id, false); },
});
// Um servidor por endereço (ex.: 127.0.0.1 para o próprio Atlas e o IP da rede para o proxy), todos com o mesmo atendimento.
const enderecos = enderecosDaEntrada(ENDERECO);
const atender = server.listeners("request")[0] as Parameters<typeof createServer>[0];
const servidores = enderecos.map((_, i) => (i === 0 ? server : createServer(atender)));
servidores.forEach((s, i) => s.listen(PORTA, enderecos[i], () => console.log(`atlas-entrada em http://${enderecos[i].includes(":") ? `[${enderecos[i]}]` : enderecos[i]}:${PORTA} (origem pública ${ORIGEM})`)));
encerrarNosSinais(server, async () => { for (const s of servidores.slice(1)) { s.close(); s.closeAllConnections(); } await fechar(); });
