/** Herdr: em que espaço a aba da missão nasce. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { espacoDaPasta } from "../src/core/herdr.ts";
test("herdr: espaço da pasta da missão (o mais específico, só desta máquina)", () => {
  const es = [
    { id: "a", name: "cliente-a", folder: "/home/f/Work/cliente-a", machine: null },
    { id: "b", name: "lab", folder: "/home/f/Work", machine: null },
    { id: "c", name: "remoto", folder: "/home/f/Work/cliente-a/atlas", machine: "sm1" },
  ];
  assert.equal(espacoDaPasta(es, "/home/f/Work/cliente-a/atlas")?.id, "a");
  assert.equal(espacoDaPasta(es, "/home/f/Work/outro")?.id, "b");
  assert.equal(espacoDaPasta(es, "/tmp"), null);
  assert.equal(espacoDaPasta(es, "/home/f/Work/cliente-a-2")?.id, "b");
});

test("herdr: espaço que aponta para a pasta pessoal inteira não conta (largo demais)", () => {
  const es = [
    { id: "h", name: "lab-network", folder: "/home/f", machine: null },
    { id: "a", name: "cliente-a", folder: "/home/f/Work/cliente-a", machine: null },
  ];
  assert.equal(espacoDaPasta(es, "/home/f/Work/casa", "/home/f"), null);
  assert.equal(espacoDaPasta(es, "/home/f/Work/cliente-a/x", "/home/f")?.id, "a");
  assert.equal(espacoDaPasta(es, "/home/f", "/home/f"), null);
});

const FECHADA = Object.assign(new Error("Command failed: herdr-app ls"), { code: 1, stderr: "herdr-app: no Herdr window at /home/f/.config/herdr-app/herdr-app.sock: No such file or directory (os error 2)" });
const PEDIDO = { rotulo: "missão 9", cwd: "/home/f/Work/app", argv: ["claude", "--resume", "abc"] };

/** Um Herdr de mentira: `respostas` são os resultados seguidos de `herdr-app ls` (o último se repete). */
function herdrFalso(respostas: any[], extra: Record<string, unknown> = {}) {
  const feito: string[] = [];
  let lancou = 0, n = 0;
  const d = {
    app: async (args: string[]) => {
      if (args[0] === "ls") { const r = respostas[Math.min(n++, respostas.length - 1)]; if (r instanceof Error) throw r; return r; }
      feito.push(`${args[1]} ${args[2]}`); return null;
    },
    telaGrafica: async () => true,
    lancar: async () => { lancou++; return "atlas-herdr-1"; },
    fimDaJanela: async () => null as string | null,
    esperar: async () => {},
    ...extra,
  };
  return { d, feito, lancou: () => lancou };
}

test("herdr fechado: abre a janela, espera ela responder e cria a aba da missão", async () => {
  const { abrirNoHerdr } = await import("../src/core/herdr.ts");
  const h = herdrFalso([FECHADA, FECHADA, FECHADA, { spaces: [] }]);
  const r = await abrirNoHerdr(PEDIDO, h.d);
  assert.equal(h.lancou(), 1);
  assert.equal(r.abriuJanela, true);
  assert.equal(h.feito.length, 1);
  assert.match(h.feito[0], /^space\.new .*"--resume","abc"/);
});

test("herdr aberto: não abre outra janela", async () => {
  const { abrirNoHerdr } = await import("../src/core/herdr.ts");
  const h = herdrFalso([{ spaces: [] }]);
  assert.equal((await abrirNoHerdr(PEDIDO, h.d)).abriuJanela, false);
  assert.equal(h.lancou(), 0);
});

test("herdr: dois cliques com a janela fechada abrem uma janela só", async () => {
  const { abrirNoHerdr } = await import("../src/core/herdr.ts");
  const h = herdrFalso([FECHADA, FECHADA, FECHADA, { spaces: [] }]);
  await Promise.all([abrirNoHerdr(PEDIDO, h.d), abrirNoHerdr({ ...PEDIDO, rotulo: "missão 10" }, h.d)]);
  assert.equal(h.lancou(), 1);
});

test("herdr: sem sessão gráfica não tenta abrir e diz o que fazer", async () => {
  const { abrirNoHerdr } = await import("../src/core/herdr.ts");
  const h = herdrFalso([FECHADA], { telaGrafica: async () => false });
  await assert.rejects(abrirNoHerdr(PEDIDO, h.d), /nenhuma sessão gráfica.*Só copiar/s);
  assert.equal(h.lancou(), 0);
});

test("herdr: a janela abriu e caiu, o motivo aparece; a que não responde tem prazo; sem o programa, diz que falta", async () => {
  const { abrirNoHerdr } = await import("../src/core/herdr.ts");
  const caiu = herdrFalso([FECHADA], { fimDaJanela: async () => "X11 needs libxkbcommon-x11.so.0" });
  await assert.rejects(abrirNoHerdr(PEDIDO, caiu.d), /fechou logo em seguida: X11 needs libxkbcommon-x11/);
  await assert.rejects(abrirNoHerdr(PEDIDO, herdrFalso([FECHADA]).d), /ainda não respondeu/);
  const semPrograma = herdrFalso([Object.assign(new Error("spawn herdr-app ENOENT"), { code: "ENOENT" })]);
  await assert.rejects(abrirNoHerdr(PEDIDO, semPrograma.d), /não está instalado/);
  assert.equal(semPrograma.lancou(), 0);
  const outro = herdrFalso([Object.assign(new Error("x"), { code: 1, stderr: "protocolo desconhecido" })]);
  await assert.rejects(abrirNoHerdr(PEDIDO, outro.d), /protocolo desconhecido/);
  assert.equal(outro.lancou(), 0);
});

test("herdr: a janela nasce fora do atlas-core, e fechar a janela não derruba os terminais", async () => {
  const { argvDaJanela, temTela, motivoDaQueda } = await import("../src/core/herdr.ts");
  const a = argvDaJanela("/home/f/.local/bin/herdr-app", "atlas-herdr-1");
  assert.equal(a[0], "systemd-run");
  for (const x of ["--user", "--unit=atlas-herdr-1", "KillMode=process"]) assert.ok(a.includes(x), x);
  assert.equal(a.at(-1), "/home/f/.local/bin/herdr-app");
  assert.ok(argvDaJanela("/x/herdr-app", "u", "/tmp/casa").includes("--setenv=HERDR_APP_HOME=/tmp/casa"));
  assert.equal(temTela("PATH=/bin\nDISPLAY=:0\n"), true);
  assert.equal(temTela("WAYLAND_DISPLAY=wayland-1"), true);
  assert.equal(temTela("PATH=/bin\nDISPLAY=\nXDG_SESSION_TYPE=tty"), false);
  assert.equal(motivoDaQueda("thread 'main' (7) panicked at x.rs:1:2:\nX11 needs libx; install libx\nnote: run with `RUST_BACKTRACE=1` environment variable to display a backtrace\n"), "X11 needs libx; install libx");
  assert.equal(motivoDaQueda(""), "sem mensagem de erro");
});
