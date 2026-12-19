import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { lerTemaYaml } from "../src/temas/ler-yaml.ts";
import { resolverEmbutidos, TEMA_INICIAL } from "../src/temas/tema.ts";
import { cssDaRaiz, atributosDoTema } from "./src/tema.ts";
import { CATALOGO_BASE } from "./src/vocabulario.ts";

const TEMAS = join(__dirname, "src", "temas");

/** Lê e resolve os temas embutidos do disco; um tema recusado para a construção com o motivo. */
function temasEmbutidos() {
  const lidos: Record<string, unknown> = {};
  for (const id of readdirSync(TEMAS)) {
    const arq = join(TEMAS, id, "tema.yaml");
    if (!existsSync(arq)) continue;
    const r = lerTemaYaml(readFileSync(arq, "utf8"));
    if (!r.ok) throw new Error(`tema embutido ${id}: ${r.erros.map((e) => `${e.campo}: ${e.motivo}`).join("; ")}`);
    lidos[id] = r.dados;
  }
  const { temas, recusados } = resolverEmbutidos(lidos, Object.keys(CATALOGO_BASE));
  const ruins = Object.entries(recusados);
  if (ruins.length) throw new Error(ruins.map(([id, es]) => `tema embutido ${id}: ${es.map((e) => `${e.campo}: ${e.motivo}`).join("; ")}`).join("\n"));
  return temas;
}

/**
 * Temas embutidos na construção: cada tema.yaml vira um módulo de dados (sem levar a biblioteca
 * yaml para o navegador), e o index.html já sai com as variáveis e os atributos do tema inicial,
 * para o primeiro desenho não piscar mesmo sem nada guardado no navegador.
 */
function temaYaml(): Plugin {
  return {
    name: "atlas-tema-yaml",
    buildStart() { temasEmbutidos(); },
    transform(codigo, id) {
      if (!/[\\/]temas[\\/][a-z0-9-]+[\\/]tema\.yaml$/.test(id)) return null;
      const r = lerTemaYaml(codigo);
      if (!r.ok) throw new Error(`${id}: ${r.erros.map((e) => `${e.campo}: ${e.motivo}`).join("; ")}`);
      return { code: `export default ${JSON.stringify(r.dados)};`, map: null };
    },
    transformIndexHtml(html) {
      const tema = temasEmbutidos()[TEMA_INICIAL];
      if (!tema) throw new Error(`tema inicial desconhecido: ${TEMA_INICIAL}`);
      const attrs = Object.entries(atributosDoTema(tema)).map(([k, v]) => ` ${k}="${v}"`).join("");
      return html
        .replace(/<html([^>]*)>/, `<html$1${attrs}>`)
        .replace("</head>", `<style id="tema-inicial">${cssDaRaiz(tema)}</style>\n</head>`);
    },
  };
}

// A Ponte é servida pelo atlas-web (127.0.0.1:8788) a partir de ui/dist.
// Em desenvolvimento (npm run ui:dev), as rotas /api vão para o atlas-web.
export default defineConfig({
  root: __dirname,
  plugins: [temaYaml(), react()],
  // Caminhos relativos: a mesma Ponte serve em / (porta direta) e em /<id>/ (entrada única).
  base: "./",
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  server: { port: 5178, proxy: { "/api": "http://127.0.0.1:8788" } },
});
