/** Instalador: templates de unit e units geradas para estações de pacote. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderizar, unitsDaEstacao } from "../src/instalar-units.ts";

const v = { raiz: "/opt/atlas", node: "/usr/bin/node", path: "/usr/bin:/bin", ambiente: "EnvironmentFile=-%h/.config/atlas/ambiente.env" };

test("template troca todos os marcadores", () => {
  const t = "@AMBIENTE@\nWorkingDirectory=@RAIZ@\nEnvironment=PATH=@PATH@\nExecStart=@NODE@ @RAIZ@/src/core/server.ts\n";
  const r = renderizar(t, v);
  assert.doesNotMatch(r, /@[A-Z]+@/);
  assert.match(r, /ExecStart=\/usr\/bin\/node \/opt\/atlas\/src\/core\/server.ts/);
});

test("estação com script e agenda gera service e timer; sem script, nada", () => {
  const u = unitsDaEstacao({ nome: "Sensor", servico: "atlas-x", timer: "atlas-x", script: "packs/x/s.ts", agenda: "*:0/15" });
  assert.deepEqual(Object.keys(u), ["atlas-x.service", "atlas-x.timer"]);
  assert.match(renderizar(u["atlas-x.service"], v), /ExecStart=\/usr\/bin\/node \/opt\/atlas\/packs\/x\/s.ts/);
  assert.match(u["atlas-x.timer"], /OnCalendar=\*:0\/15/);
  assert.deepEqual(unitsDaEstacao({ nome: "y", servico: "atlas-y", timer: null }), {});
});
