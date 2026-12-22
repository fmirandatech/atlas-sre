import type { APIRoute } from 'astro';
import { SITE_URL } from '../consts';

// Search, user-requested fetches and training are all allowed for now:
// the project is open source under Apache-2.0. Revisit if that changes.
const AGENTS = [
	'OAI-SearchBot',
	'ChatGPT-User',
	'GPTBot',
	'Claude-SearchBot',
	'Claude-User',
	'ClaudeBot',
	'PerplexityBot',
	'Perplexity-User',
	'Googlebot',
];

export const GET: APIRoute = () => {
	const body = [
		...AGENTS.flatMap((ua) => [`User-agent: ${ua}`, 'Allow: /', '']),
		'User-agent: *',
		'Allow: /',
		'',
		`Sitemap: ${SITE_URL}/sitemap-index.xml`,
		'',
	].join('\n');
	return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
