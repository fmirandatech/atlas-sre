// Reads the docs content folder and returns each page's id, title and
// description from its frontmatter. Used at config time to build the page
// index inside llms.txt (the plugin only lists the bundle files by itself).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = new URL('../src/content/docs/', import.meta.url).pathname;

function walk(dir) {
	return readdirSync(dir).flatMap((name) => {
		const p = join(dir, name);
		return statSync(p).isDirectory() ? walk(p) : /\.mdx?$/.test(name) ? [p] : [];
	});
}

function field(fm, key) {
	const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
	if (!m) return '';
	return m[1].trim().replace(/^(['"])(.*)\1$/, '$2');
}

export function docsPages() {
	return walk(ROOT)
		.map((file) => {
			const src = readFileSync(file, 'utf8');
			const fm = (src.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
			const id = relative(ROOT, file).split(sep).join('/').replace(/\.mdx?$/, '').replace(/\/index$/, '');
			const lang = id.startsWith('pt-br/') ? 'pt-br' : 'en';
			const order = Number(field(fm, '  order') || 999);
			return { id, lang, title: field(fm, 'title'), description: field(fm, 'description'), order, sourceFile: field(fm, 'sourceFile'), sourceCommit: field(fm, 'sourceCommit') };
		})
		.sort((a, b) => a.id.localeCompare(b.id));
}
