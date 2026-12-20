/**
 * A parada de um serviço. server.close() espera as conexões abertas, e a transmissão ao vivo de um
 * navegador nunca termina sozinha: sem fechá-las, o systemd esperava 90 s e matava o processo.
 */
import type { Server } from "node:http";

export function encerrar(server: Server, arrumar: () => Promise<unknown>, sair: () => void, prazoMs = 3000): void {
  let saiu = false;
  const fim = () => { if (!saiu) { saiu = true; clearTimeout(prazo); sair(); } };
  const prazo = setTimeout(fim, prazoMs);
  server.close(() => void arrumar().then(fim, fim));
  server.closeAllConnections();
}

export function encerrarNosSinais(server: Server, arrumar: () => Promise<unknown>): void {
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => encerrar(server, arrumar, () => process.exit(0)));
}
