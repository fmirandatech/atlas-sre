/** The atlas-atualizar service: takes the request and updates. Everything is imported here, before the code is switched. */
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { lerRegistro } from "../registro.ts";
import { atualizar, lerEnv } from "./atualizar.ts";
import { GIT, baixarAnexo } from "./origem.ts";
import { pegarPedido } from "./pedido.ts";
import { lerMarca, mudarEstado, rodarDeVerdade } from "./troca.ts";

const raiz = resolve(import.meta.dirname, "..", ".."), home = homedir(), node = process.execPath;
// Asked to stop: before the switch, nothing has changed and it can leave; during it, it goes to the end.
process.on("SIGTERM", () => {
  if (lerMarca(home)) { console.log("a troca está no meio; termino antes de parar"); return; }
  mudarEstado(home, { fase: "falhou", erro: "a atualização foi cancelada; nada mudou", missoes: undefined });
  process.exit(0);
});

const ou = <T>(f: () => T): T => {
  try { return f(); } catch (e: any) { mudarEstado(home, { fase: "falhou", erro: e.message }); console.error(e.message); process.exit(0); }
};
const pedido = ou(() => pegarPedido(home));
if (!pedido) { console.log("nenhum pedido de atualização"); process.exit(0); }
const pacotes = ou(lerRegistro);
await atualizar({
  raiz, home, node, npm: join(dirname(node), "npm"), versaoDoNode: process.versions.node, git: GIT, baixar: baixarAnexo,
  rodar: rodarDeVerdade, esperar: (ms) => new Promise((r) => setTimeout(r, ms)), log: (t) => console.log(t),
  portas: (us) => us.flatMap((u) => {
    if (u === "atlas-entrada.service") return [Number(lerEnv(join(home, ".config", "atlas", "entrada.env")).ATLAS_ENTRADA_PORTA) || 8780];
    const m = /^atlas-(core|web)@(.+)\.service$/.exec(u), p = m && pacotes.find((x) => x.id === m[2]);
    return p ? [m[1] === "core" ? p.porta_core : p.porta_web] : [];
  }),
}, pedido).catch((e) => { console.error(e.message); process.exit(1); });   // the recovery takes over (OnFailure)
