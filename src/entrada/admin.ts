/**
 * Define o administrador da entrada pelo terminal (VPS, ou quem prefere não usar a tela).
 *   node src/entrada/admin.ts             pergunta o nome e a senha (a senha não aparece na tela)
 * Só cria quando ainda não há nenhuma conta; depois disso, as contas se gerenciam em Configuração › Contas.
 */
import { createInterface } from "node:readline";
import { abrirBanco } from "./banco.ts";
import { criarPrimeiroAdmin, haContas, validarSenha } from "./contas.ts";

function perguntar(texto: string, oculto = false): Promise<string> {
  return new Promise((ok) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculto) (rl as any)._writeToOutput = (s: string) => { if (s.includes(texto)) process.stdout.write(s); };
    rl.question(texto, (r) => { rl.close(); if (oculto) process.stdout.write("\n"); ok(r.trim()); });
  });
}

const { q, fechar } = await abrirBanco();
try {
  if (await haContas(q)) { console.log("Já existe uma conta. Gerencie as contas pela interface do Atlas, em Configuração › Contas."); process.exit(0); }
  const nome = (await perguntar("Nome da conta de administrador: ")).toLowerCase();
  const senha = await perguntar("Senha (pelo menos 12 caracteres): ", true);
  const motivo = validarSenha(senha); if (motivo) throw new Error(motivo);
  if (senha !== await perguntar("Repita a senha: ", true)) throw new Error("as senhas não conferem");
  await criarPrimeiroAdmin(q, nome, senha);
  console.log(`Administrador ${nome} criado. Abra o endereço da entrada e entre com ele.`);
} catch (e: any) {
  console.error(`Não foi possível criar o administrador: ${e.message}`);
  process.exitCode = 1;
} finally { await fechar(); }
