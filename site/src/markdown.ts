// Helpers for the Markdown twin of each docs page.
import { REPO_RAW } from './consts';

/** `/docs/install.md` for id `docs/install`; `/docs.md` for the docs index. */
export function markdownPath(id: string): string {
	return `/${id.replace(/\/index$/, '')}.md`;
}

/**
 * Turns a page body into standalone Markdown: images that point at the
 * repository's docs/assets folder become absolute links to the file in the
 * repository, so the Markdown works outside the site. HTML comments (internal
 * TODOs) are dropped.
 */
export function standaloneMarkdown(title: string, description: string | undefined, body: string): string {
	const fixed = body
		.replace(/<!--[\s\S]*?-->\n?/g, '')
		.replace(/\]\(@assets\/([^)\s]+)\)/g, `](${REPO_RAW}/docs/assets/$1)`);
	const head = `# ${title}\n\n${description ? `> ${description}\n\n` : ''}`;
	return head + fixed.trim() + '\n';
}
