// Sanity check of the built site (run after `npm run build`): both languages,
// the agent-facing files and the Markdown twin of every docs page.
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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

// Translation drift: an English page translates docs/X.md as of sourceCommit.
// Warn (not fail) when docs/X.md changed after that commit.
const repo = new URL('../../', import.meta.url).pathname;
const warnings = [];
for (const p of docsPages().filter((p) => p.lang === 'en' && p.sourceFile)) {
	if (!p.sourceCommit) {
		warnings.push(`${p.id}: has sourceFile but no sourceCommit`);
		continue;
	}
	try {
		const log = execFileSync('git', ['-C', repo, 'log', '--format=%h %cs %s', `${p.sourceCommit}..HEAD`, '--', p.sourceFile], { encoding: 'utf8' }).trim();
		if (log) warnings.push(`${p.id}: ${p.sourceFile} changed after ${p.sourceCommit}; update the translation and sourceCommit:\n    ${log.split('\n').join('\n    ')}`);
	} catch {
		warnings.push(`${p.id}: could not compare ${p.sourceFile} with ${p.sourceCommit} (no git history here?)`);
	}
}
for (const w of warnings) console.warn(`warning: ${w}`);

if (problems.length) {
	console.error(problems.join('\n'));
	process.exit(1);
}
console.log(`ok: ${docsPages().length} docs pages, both landings, llms.txt, robots.txt, sitemap`);
