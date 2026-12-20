/** Encerrar um serviço com navegador aberto: a transmissão ao vivo não pode segurar a parada. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, get } from "node:http";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { encerrar } from "../src/encerrar.ts";

test("encerrar: com uma transmissão aberta, fecha logo, arruma a casa e sai", async () => {
  const s = createServer((_q, r) => { r.writeHead(200, { "content-type": "text/event-stream" }); r.write("data: oi\n\n"); });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  await new Promise<void>((ok) => { get({ port: (s.address() as AddressInfo).port, host: "127.0.0.1" }, (r) => { r.on("error", () => {}); r.once("data", () => ok()); }).on("error", () => {}); });
  const passos: string[] = [], inicio = Date.now();
  await new Promise<void>((ok) => encerrar(s, async () => { passos.push("banco"); }, () => { passos.push("saiu"); ok(); }));
  assert.deepEqual(passos, ["banco", "saiu"]);
  assert.ok(Date.now() - inicio < 1500);
});

test("encerrar: se a arrumação travar ou falhar, sai do mesmo jeito", async () => {
  for (const arrumar of [() => new Promise<void>(() => {}), () => Promise.reject(new Error("banco fora"))]) {
    const s = createServer(); await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
    await new Promise<void>((ok) => encerrar(s, arrumar, ok, 50));
  }
});

test("os três serviços usam a mesma parada", () => {
  for (const arq of ["src/entrada/main.ts", "src/dashboard/server.ts", "src/core/server.ts"])
    assert.match(readFileSync(new URL(`../${arq}`, import.meta.url), "utf8"), /encerrarNosSinais\(server/, arq);
});
