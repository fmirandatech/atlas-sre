import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { standaloneMarkdown } from '../markdown';

// One Markdown file per docs page, at `<page>.md`, for agents and tools.
export const getStaticPaths = (async () => {
	const entries = await getCollection('docs', (e) => /^(pt-br\/)?docs(\/|$)/.test(e.id));
	return entries.map((entry) => ({
		params: { slug: entry.id.replace(/\/index$/, '') },
		props: { entry },
	}));
}) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) => {
	const { entry } = props as { entry: Awaited<ReturnType<typeof getCollection<'docs'>>>[number] };
	const md = standaloneMarkdown(entry.data.title, entry.data.description, entry.body ?? '');
	return new Response(md, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
