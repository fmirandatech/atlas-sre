import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { SITE_URL } from './consts';
import { markdownPath } from './markdown';

// Announces the Markdown twin of every docs page (`<page>.md`).
// Starlight already emits canonical and hreflang (including x-default).
export const onRequest = defineRouteMiddleware((context) => {
	const route = context.locals.starlightRoute;
	const id = route.entry.id;
	if (!id.startsWith('docs') && !id.startsWith('pt-br/docs')) return;

	route.head.push({
		tag: 'link',
		attrs: { rel: 'alternate', type: 'text/markdown', href: `${SITE_URL}${markdownPath(id)}` },
	});
});
