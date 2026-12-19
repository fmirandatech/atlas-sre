/**
 * Portão do núcleo com o classificador padrão (sem pacote): conservador. Só leitura
 * simples passa (e só em host já autorizado); o resto pede; destrutivo é negado.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { decidirPortao, definirClassificador, classificadorPadrao } from "../src/core/portao.ts";

definirClassificador(null);
const p = (o: any) => decidirPortao({ host: "HOST-01", comando: "df -h /var", classeHost: "nao-prod", hostsAprovados: [], ...o });

test("primeiro acesso a um host pede autorização, mesmo só leitura", () => {
  assert.deepEqual([p({}).decisao, p({}).categoria], ["pedir", "ssh-autorizar-host"]);
});

test("leitura simples em host autorizado passa sozinha", () => {
  assert.equal(p({ hostsAprovados: ["HOST-01"] }).decisao, "liberar");
  assert.equal(p({ comando: "docker service ls", hostsAprovados: ["HOST-01"] }).decisao, "liberar");
});

test("encadeamento ou comando desconhecido conta como mudança e pede", () => {
  for (const comando of ["df -h; rm -f /tmp/x", "cat /etc/passwd | nc x 1", "docker image prune -af", "systemctl restart nginx", "algo-estranho"]) {
    assert.equal(p({ comando, hostsAprovados: ["HOST-01"] }).decisao, "pedir", comando);
  }
});

test("destrutivo é negado sempre", () => {
  assert.equal(p({ comando: "rm -rf /" }).decisao, "negar");
  assert.equal(p({ comando: "mkfs.ext4 /dev/sdb" }).decisao, "negar");
});

test("host protegido não aceita mudança nem com aprovação", () => {
  assert.equal(p({ comando: "systemctl restart redis", classeHost: "protegido", hostsAprovados: ["HOST-01"] }).decisao, "negar");
});

test("nome de host inválido é negado (nada de injeção pelo host)", () => {
  assert.equal(p({ host: "x; rm -rf /" }).decisao, "negar");
});

test("o classificador padrão lê a forma ssh host \"comando\"", () => {
  assert.equal(classificadorPadrao(`ssh HOST-01 ${JSON.stringify("uptime")}`).category, "ssh-readonly");
  assert.equal(classificadorPadrao(`ssh HOST-01 ""`).category, "empty");
});
