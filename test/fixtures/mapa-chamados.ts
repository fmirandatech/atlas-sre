// Mapa de chamados de teste (dados inventados) e a pasta de pacote com ele.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const MAPA_YAML = `
chamados:
  url: https://chamados.exemplo/browse/{chave}
  prefixos: [PROJ]
  meus:
    ferramenta: falso/buscar
    argumentos: { consulta: meus }
    itens: issues
    proxima: { resposta: proxima, argumento: pagina }
    maximo: 300
    campos: { chave: key, titulo: summary, status: status.name, prioridade: priority.name, projeto: project.key, time: time.name,
      requisitante: reporter.display_name, responsavel: assignee.display_name, criado: created, atualizado: updated, rotulos: labels, comentarios: comments }
    comentario: { autor: author.display_name, em: created, texto: body }
  eu: { ferramenta: falso/quem_sou, argumentos: {}, nome: user.display_name, id: user.account_id }
  ler:
    ferramenta: falso/ler
    argumentos: { chave: "{chave}" }
    campos: { chave: key, titulo: summary, status: status.name, prioridade: priority.name, projeto: project.key, time: time.name,
      requisitante: reporter.display_name, responsavel: assignee.display_name, criado: created, atualizado: updated, rotulos: labels,
      comentarios: comments, descricao: description, tipo: issue_type.name, responsavel_id: assignee.account_id }
  comentar: { ferramenta: falso/comentar, argumentos: { chave: "{chave}", corpo: "{texto}" }, id: comment.id }
  url_comentario: "https://chamados.exemplo/browse/{chave}?focusedCommentId={id}"
  usuarios: { ferramenta: falso/usuarios, argumentos: { busca: "{nome}", chave: "{chave}" }, itens: users, nome: display_name, id: account_id }
  mencao: "[~accountid:{id}]"
  bola: { status_aguardando: "aguardando cliente", rotulo_encaminhado: encaminhado, time_proprio: plataforma, automacao: "robo|bot" }
  pedido: .atlas/chamados/followup.md
`;

export function pastaComMapa(yaml = MAPA_YAML): string {
  const p = mkdtempSync(join(tmpdir(), "mapa-"));
  mkdirSync(join(p, ".atlas", "chamados"), { recursive: true });
  writeFileSync(join(p, ".atlas", "pacote.yaml"), `nome: Teste\n${yaml}`);
  writeFileSync(join(p, ".atlas", "chamados", "followup.md"), "Follow-up do {chave} ({titulo}) de {operador}.");
  return p;
}

