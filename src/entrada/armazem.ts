/**
 * O armazém da entrada sobre o banco atlas_entrada: cada operação do servidor ligada à função de contas.ts.
 * Fora do main.ts para ser testável (o main sobe o servidor ao ser importado).
 */
import type { Armazem } from "./server.ts";
import type * as Contas from "./contas.ts";
import type { Q } from "./contas.ts";

export function armazemDoBanco(q: Q, c: typeof Contas): Armazem {
  // Hash fixo para conferir senha de conta que não existe (o tempo de resposta não revela quais contas existem).
  let hashFalso: Promise<string> | null = null;
  const falso = () => (hashFalso ??= c.hashSenha("conta-inexistente-" + Math.random()));
  return {
    sessaoValida: (id) => c.sessaoValida(q, id),
    async conferirLogin(nome, senha) {
      const conta = await c.contaPorNome(q, nome);
      // Confere mesmo sem conta (hash fixo), para o tempo de resposta não revelar quais contas existem.
      const ok = await c.conferirSenha(senha, conta?.hash ?? await falso());
      return conta && conta.ativa && ok ? { nome: conta.nome, papel: conta.papel, pacotes: conta.pacotes, ativa: true } : null;
    },
    async contaAtiva(nome) {
      const conta = await c.contaPorNome(q, nome);
      return conta?.ativa ? { nome: conta.nome, papel: conta.papel, pacotes: conta.pacotes, ativa: true } : null;
    },
    abrirSessao: (nome, longa) => c.abrirSessao(q, nome, longa),
    fecharSessao: (id) => c.fecharSessao(q, id),
    haContas: () => c.haContas(q),
    criarPrimeiroAdmin: (nome, senha) => c.criarPrimeiroAdmin(q, nome, senha),
    listarContas: () => c.listarContas(q),
    criarConta: (d) => c.criarConta(q, d),
    alterarConta: (nome, m) => c.alterarConta(q, nome, m),
    evento: (tipo, conta, ip, dados) => c.registrarEvento(q, tipo, conta, ip, dados),
    lerPreferencias: (conta) => c.lerPreferencias(q, conta),
    salvarPreferencias: (conta, p, pacote) => c.salvarPreferencias(q, conta, p, pacote),
  };
}
