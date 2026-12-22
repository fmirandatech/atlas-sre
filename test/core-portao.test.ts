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

test("a command with more than one line is never a simple read, even if a package classifier says so", () => {
  const aprovado = { hostsAprovados: ["HOST-01"] };
  for (const comando of ["df -h\nalgo-estranho", "uptime\r\nalgo-estranho", "cat /tmp/a \\\nalgo-estranho"]) {
    assert.deepEqual([p({ comando, ...aprovado }).decisao, p({ comando, ...aprovado }).categoria], ["pedir", "ssh-mutating"], comando);
    assert.equal(p({ comando, ...aprovado, classeHost: "protegido" }).decisao, "negar", comando);
  }
  assert.equal(p({ comando: "df -h\n", ...aprovado }).decisao, "liberar");   // only a trailing line break
  definirClassificador(() => ({ decision: "allow", reason: "leitura", category: "ssh-readonly" }));
  try { assert.equal(p({ comando: "df -h\nalgo-estranho", ...aprovado }).decisao, "pedir"); }
  finally { definirClassificador(null); }
});

test("a read command with an option that changes the host, writes a file or reaches another host asks", () => {
  for (const comando of [
    "ip link set eth0 down", "ip addr add 192.0.2.9/24 dev eth0", "ip a flush dev eth0", "ip route del default",
    "date -s 2020-01-01", "date --set=2020-01-01", "date -us 10:00", "date 010100002020", "hostname outro", "hostname -F /tmp/x",
    "journalctl --vacuum-size=1K", "journalctl --vac 1K", "journalctl --rotate", "journalctl -u nginx --flush", "journalctl --cursor-file=/tmp/x",
    "ss -K dst 192.0.2.1", "ss -tK", "ss --kill", "ss -D /tmp/x", "systemctl status -H outro nginx", "systemctl show --host=outro",
    "df-outro", "uptime.sh",
    // the same options, written so that only the shell reveals them
    "journalctl '--rotate'", 'journalctl "--rotate"', "journalctl \\--rotate", "journalctl {--rotate,-q}", "journalctl --since=x$IFS--rotate", "ss '-K'", "systemctl status '-Houtro'",
  ]) {
    assert.equal(p({ comando, hostsAprovados: ["HOST-01"] }).decisao, "pedir", comando);
    assert.equal(p({ comando, classeHost: "protegido", hostsAprovados: ["HOST-01"] }).decisao, "negar", comando);
  }
});

test("everyday reads still pass on an authorized host", () => {
  for (const comando of [
    "ip a", "ip addr", "ip addr show dev eth0", "ip link show", "ip route", "ip route get 192.0.2.1", "ip route list",
    "date", "date -u", "date +%F", "date '+%F %T'", "date -u +%s", "hostname", "hostname -f", "hostname -I",
    "journalctl -u nginx -n 100 --no-pager", "journalctl --since '1 hour ago' -p err", "journalctl --disk-usage", "journalctl -xeu nginx",
    "ss -tlnp", "ss -s", "ss state established", "systemctl status nginx --no-pager", "systemctl list-units --failed",
    "uptime", "free -m", "du -x --max-depth=1 /var", "top -b -n 1", "docker ps -a", "kubectl get pods -A", "cat /etc/hosts",
  ]) assert.equal(p({ comando, hostsAprovados: ["HOST-01"] }).decisao, "liberar", comando);
});
