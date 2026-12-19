// Pasta temporária com o secrets-<id>.env falso de uma instância de teste (o config.ts exige em instância).
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function pastaDeSegredos(...ids: string[]): string {
  const d = mkdtempSync(join(tmpdir(), "segredos-"));
  for (const id of ids) writeFileSync(join(d, `secrets-${id}.env`), `ATLAS_DB_USER=atlas_${id}\nATLAS_DB_PASSWORD=teste\n`, { mode: 0o600 });
  return d;
}
