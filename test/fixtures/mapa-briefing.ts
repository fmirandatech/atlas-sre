// Pasta de pacote com os blocos briefing: e frentes: (dados inventados) e os arquivos de contexto e pedido.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function pastaComBriefing(extra = "") {
  const p = mkdtempSync(join(tmpdir(), "briefing-"));
  mkdirSync(join(p, ".atlas", "briefing"), { recursive: true });
  mkdirSync(join(p, ".atlas", "frentes"), { recursive: true });
  writeFileSync(join(p, ".atlas", "briefing", "contexto.md"), "Você é o copiloto da Ana.");
  writeFileSync(join(p, ".atlas", "briefing", "diario.md"), "Briefing do dia.\n\n{dossie}");
  writeFileSync(join(p, ".atlas", "briefing", "semanal.md"), "Semana de {de} a {ate}.\n\n{dossie}");
  writeFileSync(join(p, ".atlas", "frentes", "contexto.md"), "Organize as frentes da Ana.");
  writeFileSync(join(p, ".atlas", "pacote.yaml"), `nome: T
briefing:
  jira: { atribuidos: "assignee = currentUser()", seguindo: "watcher = currentUser()", maximo: 3, comentarios: 5 }
  gitlab: { provedor: gl, max_detalhe: 10 }
  rede: { sonda: "127.0.0.1:1", timeout: 1 }
  contexto: .atlas/briefing/contexto.md
  pedidos: { diario: .atlas/briefing/diario.md, semanal: .atlas/briefing/semanal.md }
  modelos: { diario: modelo-d, semanal: modelo-s }
frentes:
  jql: "assignee = currentUser() OR labels = encaminhado"
  cobranca_dias: 3
  contexto: .atlas/frentes/contexto.md
  modelo: modelo-f
  usuarios_gitlab: [ana.gl]
${extra}`);
  return p;
}
