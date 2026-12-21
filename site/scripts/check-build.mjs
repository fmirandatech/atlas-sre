// Sanity check of the built site (run after `npm run build`): both languages,
// the agent-facing files and the Markdown twin of every docs page.
import { existsSync, readFileSync } from 'node:fs';
import { docsPages } from './pages.mjs';

const dist = new URL('../dist/', import.meta.url).pathname;
const must = ['index.html', 'pt-br/index.html', 'llms.txt', 'llms-full.txt', 'llms-small.txt', 'robots.txt', 'sitemap-index.xml', 'og.png'];
const problems = [];

for (const f of must) if (!existsSync(dist + f)) problems.push(`missing ${f}`);
for (const p of docsPages()) {
	if (!existsSync(`${dist}${p.id}.md`)) problems.push(`missing ${p.id}.md`);
	const html = `${dist}${p.id}/index.html`;
	if (!existsSync(html)) problems.push(`missing ${p.id}/index.html`);
	else if (!readFileSync(html, 'utf8').includes('type="text/markdown"')) problems.push(`no markdown link in ${p.id}`);
	if (!p.description) problems.push(`no description in ${p.id}`);
}
for (const f of ['index.html', 'pt-br/index.html']) {
	const h = existsSync(dist + f) ? readFileSync(dist + f, 'utf8') : '';
	for (const s of ['hreflang="x-default"', 'application/ld+json', 'FAQPage', 'rel="canonical"']) if (!h.includes(s)) problems.push(`${f}: no ${s}`);
}
const robots = existsSync(dist + 'robots.txt') ? readFileSync(dist + 'robots.txt', 'utf8') : '';
for (const ua of ['OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'Claude-SearchBot', 'Claude-User', 'ClaudeBot', 'PerplexityBot', 'Perplexity-User', 'Googlebot'])
	if (!robots.includes(`User-agent: ${ua}`)) problems.push(`robots.txt: no ${ua}`);

if (problems.length) {
	console.error(problems.join('\n'));
	process.exit(1);
}
console.log(`ok: ${docsPages().length} docs pages, both landings, llms.txt, robots.txt, sitemap`);
