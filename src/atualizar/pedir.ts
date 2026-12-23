/** ./atualizar.sh: shows what would be installed, asks the person, and follows the service to the end. */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { buscarNoGitHub } from "../entrada/atualizacao.ts";
import { canalPadrao, novaVersao, resumoEmPortugues } from "../entrada/versoes.ts";
import { estadoAtual, pedir } from "./pedido.ts";
import { FIM, type Fase } from "./troca.ts";

const home = homedir(), args = process.argv.slice(2), sc = (a: string[]) => new Promise<string>((ok, erro) => execFile("systemctl", ["--user", ...a], (e, so) => (e ? erro(e) : ok(so))));
const sair = (t: string): never => { console.error(t); process.exit(1); };
const NOMES: Partial<Record<Fase, string>> = {
  conferindo: "conferindo esta instalação", baixando: "baixando e conferindo a assinatura", preparando: "preparando a versão nova, com o Atlas no ar",
  esperando: "esperando as missões terminarem", copiando: "fazendo o backup", trocando: "trocando a versão; o Atlas fica fora do ar por um instante",
  testando: "conferindo se tudo subiu", voltando: "voltando para a versão anterior",
};

const desconhecido = args.find((a) => a !== "--quando-terminarem");
if (desconhecido) sair("uso: ./atualizar.sh [--quando-terminarem]\n  --quando-terminarem   espera as missões em andamento antes de trocar a versão");
if (!process.stdin.isTTY) sair("a atualização é decidida por uma pessoa: rode ./atualizar.sh num terminal.");
const atual = String(JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8")).version);
const nova = novaVersao(await buscarNoGitHub().catch((e) => sair(e.message)), atual, canalPadrao(atual));
if (!nova) { console.log(`O Atlas ${atual} já é a versão mais nova.`); process.exit(0); }
console.log(`Atlas ${atual} → ${nova!.versao}\n\n${resumoEmPortugues(nova!.texto)}\n`);
if (!nova!.assinada) sair("Esta versão ainda não foi assinada, e por isso o Atlas não a instala sozinho.");
const rl = createInterface({ input: process.stdin, output: process.stdout });
const sim = /^s(im)?$/i.test((await rl.question("Fazer o backup e atualizar agora? [s/N] ")).trim()); rl.close();
if (!sim) { console.log("Nada mudou."); process.exit(0); }
await pedir(home, atual, { para: nova!.versao, quando: args.length ? "sem-missoes" : "agora", quem: `${userInfo().username} (terminal)` }, sc).catch((e) => sair(e.message));

let ultima = "";
for (;;) {
  const e = await estadoAtual(home, sc);
  if (e && e.fase !== ultima) { ultima = e.fase; if (NOMES[e.fase]) console.log(`  ${NOMES[e.fase]}…`); }
  if (e && FIM.includes(e.fase)) {
    if (e.backup) console.log(`  backup: ${e.backup}`);
    if (e.fase === "pronto") { console.log(`\nPronto: o Atlas está na versão ${e.para}.`); process.exit(0); }
    sair(`\n${e.fase === "falhou" ? "Não atualizei, e nada mudou" : e.fase === "voltou" ? `Voltei para a versão ${e.de}` : "Preciso da sua ajuda"}: ${e.erro}\nPara ver os detalhes: journalctl --user -u atlas-atualizar -u atlas-atualizar-retomar`);
  }
  await new Promise((r) => setTimeout(r, 700));
}
