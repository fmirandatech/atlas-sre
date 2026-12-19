/**
 * As integrações do pacote (servidores do .mcp.json da pasta) vistas pelo atlas-core, para as telas
 * lerem por elas (chamados, e depois alertas, esteira…). Conecta na primeira chamada, reconecta uma
 * vez se o servidor caiu, e fecha sozinho depois de um tempo sem uso. Escrita pela tela só acontece
 * no clique do operador, e quem chama registra.
 */
import { conectarIntegracoes, type Integracao } from "../mcp/integracoes.ts";

export class IntegracoesDoNucleo {
  private lista: Promise<Integracao[]> | null = null;
  private relogio: NodeJS.Timeout | null = null;
  private pasta: string;
  private opts: { timeoutMs?: number; ocioso?: number };
  constructor(pasta: string, opts: { timeoutMs?: number; ocioso?: number } = {}) { this.pasta = pasta; this.opts = opts; }

  private conectar(): Promise<Integracao[]> {
    this.lista ??= conectarIntegracoes(this.pasta, { timeoutMs: this.opts.timeoutMs ?? 15000 }).catch((e) => { this.lista = null; throw e; });
    return this.lista;
  }

  private adiarFechamento() {
    if (this.relogio) clearTimeout(this.relogio);
    this.relogio = setTimeout(() => { void this.fechar(); }, this.opts.ocioso ?? 10 * 60_000);
    this.relogio.unref();
  }

  /**
   * exige "leitura": recusa ferramenta classificada como escrita (a tela só lê sozinha).
   * repetir false (escrita): se a chamada falhar no meio, não repete; diz que o resultado é incerto.
   */
  async chamar(ref: string, args: unknown, opts: { exige?: "leitura"; repetir?: boolean } = {}): Promise<{ texto: string; erro: boolean }> {
    const [servidor, ferramenta] = ref.split("/");
    for (let tentativa = 0; ; tentativa++) {
      const i = (await this.conectar()).find((x) => x.servidor === servidor && x.ferramenta === ferramenta);
      if (!i) {
        if (tentativa === 0 && this.lista) { await this.fechar(); continue; }   // o servidor pode ter ficado de fora: tenta subir de novo uma vez
        throw new Error(`o pacote não tem a ferramenta ${ref} no .mcp.json (ou o servidor ${servidor} não subiu)`);
      }
      if (opts.exige === "leitura" && i.tipo !== "leitura") throw new Error(`a ferramenta ${ref} não é de leitura; a tela só lê sozinha (confira o mapa no .atlas/pacote.yaml)`);
      this.adiarFechamento();
      try { return await i.chamar(args); }
      catch (e) {
        if (opts.repetir === false) {
          await this.fechar();
          throw new Error(`não sei se ${ref} foi feito (a conexão caiu no meio): confira no sistema antes de tentar de novo`);
        }
        if (tentativa > 0) throw new Error(`o MCP ${servidor} não respondeu: ${String((e as any)?.message ?? e).slice(0, 200)}`);
        await this.fechar();
      }
    }
  }

  async fechar(): Promise<void> {
    if (this.relogio) { clearTimeout(this.relogio); this.relogio = null; }
    const l = this.lista;
    this.lista = null;
    if (l) await Promise.all((await l.catch(() => [])).map((i) => i.fechar()));
  }
}

let doPacote: IntegracoesDoNucleo | null = null;
/** As integrações da pasta do pacote desta instância. */
export async function integracoesDoPacote(): Promise<IntegracoesDoNucleo> {
  if (!doPacote) {
    const { pastaDaMissao } = await import("./motores/ambiente.ts");
    doPacote = new IntegracoesDoNucleo(pastaDaMissao());
  }
  return doPacote;
}
