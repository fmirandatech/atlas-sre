import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Nenhuma cor escrita fora de tema: em ui/src, cor só em ui/src/temas/<id>/tema.yaml.
// O resto lê as variáveis CSS do tema aplicado (ou, em JS, cor() de ui/src/tema.ts).
const UI = join(dirname(fileURLToPath(import.meta.url)), "..", "ui", "src");

/** Cores fixas num texto: #rgb, #rrggbb, #rrggbbaa, 0xrrggbb, rgb()/rgba()/hsl()/hsla(). */
export function coresFixas(texto: string): string[] {
  const sem = texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const achados = [
    ...sem.matchAll(/(?<![\w&])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g),
    ...sem.matchAll(/\b0x[0-9a-fA-F]{6}\b/g),
    ...sem.matchAll(/\b(?:rgba?|hsla?)\(/g),
  ];
  return achados.map((m) => m[0]);
}

function arquivos(pasta: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(pasta, { withFileTypes: true })) {
    const p = join(pasta, f.name);
    if (f.isDirectory()) { if (p !== join(UI, "temas")) out.push(...arquivos(p)); }
    else if (/\.(css|tsx?)$/.test(f.name)) out.push(p);
  }
  return out;
}

test("coresFixas: acha hex, 0x e rgb/hsl; ignora rota, entidade e comentário", () => {
  assert.deepEqual(coresFixas("a { color: #fff; background: #0a0d12cc; }"), ["#fff", "#0a0d12cc"]);
  assert.deepEqual(coresFixas("new THREE.Color(0x3cc6d4)"), ["0x3cc6d4"]);
  assert.deepEqual(coresFixas("x: rgba(0,0,0,.5); y: hsl(0 0% 0%)"), ["rgba(", "hsl("]);
  assert.deepEqual(coresFixas('location.hash = "#ponte"; href="#missao-12"; "&#123;"'), []);
  assert.deepEqual(coresFixas("/* antes era #e3a23f */\n// e #fff\nok"), []);
});

test("nenhuma cor fixa em ui/src fora de ui/src/temas/", () => {
  const erros: string[] = [];
  for (const a of arquivos(UI)) {
    const achados = coresFixas(readFileSync(a, "utf8"));
    if (achados.length) erros.push(`${relative(UI, a).split(sep).join("/")}: ${achados.join(" ")}`);
  }
  assert.deepEqual(erros, []);
});
