// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLlmsTxt from 'starlight-llms-txt';
import { docsPages } from './scripts/pages.mjs';

// The public URL: SITE_URL overrides the project's domain (e.g. for previews).
const SITE_URL = (process.env.SITE_URL || 'https://atlas.postbridges.io').replace(/\/+$/, '');
const REPO_URL = 'https://github.com/fmirandatech/atlas-sre';

// Same order as the sidebar, so llms.txt reads like the docs.
const SECTIONS = ['docs', 'docs/install', 'docs/update', 'docs/concepts/', 'docs/guides/', 'docs/reference/'];
const rank = (id) => {
	const bare = id.replace(/^pt-br\//, '');
	const i = SECTIONS.findIndex((s) => (s.endsWith('/') ? bare.startsWith(s) : bare === s));
	return i < 0 ? 99 : i;
};
const pages = docsPages().sort((a, b) => rank(a.id) - rank(b.id) || a.order - b.order || a.id.localeCompare(b.id));
const pageList = (lang) =>
	pages
		.filter((p) => p.lang === lang)
		.map((p) => `- [${p.title}](${SITE_URL}/${p.id}.md): ${p.description}`)
		.join('\n');

const llmsDetails = `Instructions for agents: Atlas SRE is in beta and runs only on Linux with systemd. Its interface is in Brazilian Portuguese; the English docs give the on-screen Portuguese name of each area. Open only the pages relevant to the question. Every page below is plain Markdown; the same page as HTML lives at the same path without \`.md\`. Facts about security (what listens where, what is never stored) are in the security model page; prefer it over guesses.

Source code and issues: ${REPO_URL} (Apache-2.0).

Documentation pages (English):

${pageList('en')}

Documentation pages (Brazilian Portuguese, same content):

${pageList('pt-br')}`;

export default defineConfig({
	site: SITE_URL,
	trailingSlash: 'ignore',
	vite: {
		// Screenshots live once, in the repository's docs/assets folder.
		server: { fs: { allow: ['..'] } },
	},
	integrations: [
		starlight({
			title: 'Atlas SRE',
			description:
				'A command bridge for your AI agents: dispatch missions to Claude Code agents, answer permission requests as cards, keep an audit trail.',
			logo: { src: './src/assets/logo.svg', alt: 'Atlas SRE' },
			favicon: '/favicon.svg',
			defaultLocale: 'root',
			locales: {
				root: { label: 'English', lang: 'en' },
				'pt-br': { label: 'Português (Brasil)', lang: 'pt-BR' },
			},
			customCss: [
				'@fontsource-variable/manrope',
				'@fontsource/saira-condensed/500.css',
				'@fontsource/saira-condensed/600.css',
				'@fontsource/jetbrains-mono/400.css',
				'./src/styles/tokens.css',
				'./src/styles/starlight.css',
			],
			components: {
				// Text link instead of a third-party logo icon.
				SocialIcons: './src/components/RepoLink.astro',
			},
			routeMiddleware: './src/routeData.ts',
			editLink: { baseUrl: `${REPO_URL}/edit/main/site/` },
			lastUpdated: false,
			head: [
				{ tag: 'link', attrs: { rel: 'describedby', href: '/llms.txt', type: 'text/plain' } },
				{ tag: 'meta', attrs: { property: 'og:image', content: `${SITE_URL}/og.png` } },
				{ tag: 'meta', attrs: { name: 'twitter:image', content: `${SITE_URL}/og.png` } },
			],
			sidebar: [
				{
					label: 'Getting started',
					translations: { 'pt-BR': 'Começar' },
					items: ['docs', 'docs/install', 'docs/update'],
				},
				{
					label: 'Concepts',
					translations: { 'pt-BR': 'Conceitos' },
					items: [
						'docs/concepts/mission',
						'docs/concepts/permission-card',
						'docs/concepts/trail',
						'docs/concepts/crew',
						'docs/concepts/package',
						'docs/concepts/theme',
					],
				},
				{
					label: 'Guides',
					translations: { 'pt-BR': 'Guias' },
					items: ['docs/guides/terminal', 'docs/guides/remote-access', 'docs/guides/create-a-theme', 'docs/guides/extend-a-package', 'docs/guides/requests-between-packages'],
				},
				{
					label: 'Reference',
					translations: { 'pt-BR': 'Referência' },
					items: ['docs/reference/security-model', 'docs/reference/files-and-services', 'docs/reference/theme-file', 'docs/reference/postgres-admin'],
				},
			],
			plugins: [
				starlightLlmsTxt({
					projectName: 'Atlas SRE',
					description:
						'A command bridge for AI agents: a local web interface where engineers dispatch missions to Claude Code agents, answer their permission requests as cards on screen, and keep an audit trail of everything the agents did, with one isolated package per project. Open source (Apache-2.0), self-hosted, Linux with systemd, beta.',
					details: llmsDetails,
					promote: ['docs', 'docs/install', 'docs/concepts/**', 'docs/reference/security-model'],
					customSets: [
						{ label: 'Concepts', paths: ['docs/concepts/**'], description: 'mission, permission card, trail, crew, package and theme' },
						{ label: 'Security', paths: ['docs/reference/security-model', 'docs/guides/remote-access'], description: 'what listens where, the infrastructure gate, what is never stored' },
					],
				}),
			],
		}),
	],
});
