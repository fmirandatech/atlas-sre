/** Started by systemd when an update was cut in the middle (crash or reboot). Runs from a copy outside the Atlas folder. */
import { homedir } from "node:os";
import { desfazer, rodarDeVerdade } from "./troca.ts";

await desfazer({ home: homedir(), rodar: rodarDeVerdade, esperar: (ms) => new Promise((r) => setTimeout(r, ms)), log: (t) => console.log(t) },
  "a atualização foi interrompida no meio (a máquina reiniciou ou o processo caiu)").catch((e) => { console.error(e.message); process.exit(1); });
