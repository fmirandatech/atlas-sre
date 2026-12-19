/**
 * O markdown de dentro de uma linha (código, negrito, itálico, [[wiki]] e links), já escapado.
 * O que está entre crases fica intacto. Pura.
 */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

export function inlineMd(s: string, comWiki = false): string {
  return String(s ?? "").split(/(`[^`]+`)/).map((parte) => {
    if (/^`[^`]+`$/.test(parte)) return `<code>${esc(parte.slice(1, -1))}</code>`;
    return esc(parte)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/g, "$1<em>$2</em>")
      .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, alvo, apelido) => comWiki
        ? `<a href="#" class="wiki" data-wiki="${alvo}">${apelido ?? alvo}</a>` : `<span class="wiki">${apelido ?? alvo}</span>`)
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  }).join("");
}
