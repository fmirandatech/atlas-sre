/** Linhas da trilha (plano 6B): o que o agente fez, uma ação por linha, com o resultado e a diferença à mão. */
import { hora } from "./pecas.tsx";
import { t } from "./vocabulario.ts";

export const ROTULO_TRILHA: Record<string, string> = {
  comando: "comando", edicao: "edição", leitura: "leitura", busca: "busca", web: "web",
  ferramenta: "ferramenta", permissao: "permissão", operador: "operador", subagente: "subagente",
  get pedido() { return t("trilha.tipo.pedido"); }, get terminal() { return t("trilha.tipo.terminal"); }, get mensageiro() { return t("trilha.tipo.mensageiro"); },
};

// As classes do tipo levam o prefixo "tipo-": "leitura" sozinha é a classe de largura de leitura.
export function TrilhaLista({ itens, comMissao }: { itens: any[]; comMissao?: boolean }) {
  if (!itens.length) return <p className="pequeno fraco">Nada na trilha ainda.</p>;
  return (
    <div className="trilha">
      {itens.map((i) => (
        <div key={i.id} className={`trilha-linha tipo-${i.tipo} ${i.resultado?.erro ? "com-erro" : ""}`}>
          <span className="trilha-hora" title={i.em}>{hora(i.em)}</span>
          <span className={`trilha-tipo tipo-${i.tipo}`}>{ROTULO_TRILHA[i.tipo] ?? i.tipo}</span>
          <span className="trilha-quem">{i.tipo === "operador" || ((i.tipo === "permissao" || i.tipo === "pedido") && i.conta) ? (i.conta ?? "operador") : (i.agente ?? "")}</span>
          <div className="trilha-o-que">
            {comMissao && i.missao_id && <a className="fraco pequeno" href={`#missao-${i.missao_id}`}>missão {i.missao_id}{i.missao_titulo ? `: ${String(i.missao_titulo).slice(0, 60)}` : ""} · </a>}
            {i.tipo === "comando" ? <code>$ {i.detalhe}</code> : i.tipo === "ferramenta" ? <><b>{i.ferramenta}</b> <span className="fraco">{i.detalhe}</span></> : <span>{i.detalhe}</span>}
            {(i.resultado || i.diferenca) && (
              <details>
                <summary className="pequeno fraco">{i.diferenca ? "ver a diferença" : i.resultado?.erro ? "ver o erro" : "ver o resultado"}</summary>
                {i.diferenca && <pre className="cmd diferenca">{String(i.diferenca).split("\n").map((l: string, n: number) => <span key={n} className={l.startsWith("+") && !l.startsWith("+++") ? "mais" : l.startsWith("-") && !l.startsWith("---") ? "menos" : undefined}>{l}{"\n"}</span>)}</pre>}
                {i.resultado && <pre className="cmd">{i.resultado.resumo || "(sem saída)"}</pre>}
              </details>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
