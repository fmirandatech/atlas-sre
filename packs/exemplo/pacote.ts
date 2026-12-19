/**
 * Pacote de exemplo: o menor pacote útil, para quem instala o Atlas ver o formato.
 * Observa a própria máquina onde o Atlas roda (disco e carga), sem rede nem SSH.
 *
 * Mostra cada ponto de encaixe de um PacoteAtlas (src/core/pacote.ts):
 *  - ferramentas de leitura (disco_local, carga_local) que os agentes usam nas missões;
 *  - um papel (papeis/observador.md) e um time;
 *  - doutrina: regras do ambiente que entram no prompt;
 *  - uma estação (sensor.ts) que grava o host no inventário e abre/resolve findings.
 *
 * Para usar: em atlas.config.yaml, `pacotes: [exemplo]`, e rode `node packs/exemplo/sensor.ts`.
 * Para escrever o seu: copie esta pasta para packs/<seu-id>/ e troque o id.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PacoteAtlas } from "#atlas/core/pacote.ts";

const AQUI = dirname(fileURLToPath(import.meta.url));

const pacote: PacoteAtlas = {
  id: "exemplo",
  nome: "Exemplo (esta máquina)",
  descricao: "Observa disco e carga da máquina onde o Atlas roda. Serve de modelo para escrever um pacote.",

  papeis: [join(AQUI, "papeis")],
  times: [{
    id: "time-exemplo", nome: "Time de exemplo",
    descricao: "Um líder e o observador: mostra como um time divide o trabalho.",
    papeis: ["observador"],
    lider: "Você lidera. Peça ao observador as medições, junte e entregue um resumo de três linhas.",
  }],
  doutrina: `
Ambiente: a máquina local onde o Atlas roda (pacote de exemplo). Não há outros hosts.
- Use disco_local e carga_local antes de concluir qualquer coisa sobre a máquina.`,

  async ferramentas() {
    const { ferramentasExemplo } = await import("./ferramentas.ts");
    return ferramentasExemplo();
  },

  estacoes: [{
    id: "sensor-local", nome: "Sensor local", funcao: "mede disco e carga desta máquina a cada 15 min",
    servico: "atlas-exemplo-sensor", timer: "atlas-exemplo-sensor",
    script: "packs/exemplo/sensor.ts", agenda: "*:0/15",
  }],
};

export default pacote;
