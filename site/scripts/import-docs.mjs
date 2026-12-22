// Imports the Brazilian Portuguese guides from the repository's docs/ folder
// (the source of truth) into the site's pt-BR content, as Starlight pages.
//
// Each source file is split by its H2 headings, deterministically, following
// PAGES below. Every H2 of a source must be either mapped to a page or listed
// in SKIP with a reason, so a new section in docs/ never disappears silently:
// the script fails and says which heading is missing.
//
// The generated files are git-ignored (see site/.gitignore). Runs before
// `npm run build` and `npm run dev`.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(SITE, '..');
const OUT = join(SITE, 'src/content/docs/pt-br/docs');
const REPO_URL = 'https://github.com/fmirandatech/atlas-sre';

/** `#preamble` is the text between the H1 and the first H2. */
export const PAGES = [
	{
		source: 'INSTALAR.md',
		out: 'install.md',
		title: 'Instalar',
		description: 'Requisitos, o instalador de um comando e o primeiro acesso em http://localhost:8780.',
		order: 2,
		sections: ['#preamble', 'Requisitos', 'Instalar', 'Primeiro acesso'],
	},
	{
		source: 'INSTALAR.md',
		out: 'update.md',
		title: 'Atualizar',
		description: 'Como atualizar uma instalação do Atlas sem perder contas, missões, pacotes nem configurações.',
		order: 3,
		sections: ['Atualizar'],
	},
	{
		source: 'INSTALAR.md',
		out: 'guides/terminal.md',
		title: 'Usar o Atlas de um terminal',
		description: 'Ligar uma LLM de terminal ao Atlas pelo comando atlas, com os acessos da sua conta e cartões para tudo o que muda alguma coisa.',
		order: 1,
		sections: ['Usar o Atlas de um terminal'],
	},
	{
		source: 'INSTALAR.md',
		out: 'guides/remote-access.md',
		title: 'Acesso de outros aparelhos',
		description: 'Pôr um proxy com TLS na frente da entrada para usar o Atlas na rede local, num servidor com domínio ou atrás de um proxy em outra máquina.',
		order: 2,
		sections: ['Acesso de outros aparelhos'],
	},
	{
		source: 'INSTALAR.md',
		out: 'reference/files-and-services.md',
		title: 'Onde fica cada coisa',
		description: 'Os arquivos de configuração, as credenciais, os serviços do systemd e os comandos para ver os registros.',
		order: 2,
		sections: ['Onde fica cada coisa', 'Serviços', 'Contas e pacotes', 'Instalação manual (avançado)'],
	},
	{
		source: 'INSTALAR.md',
		out: 'reference/postgres-admin.md',
		title: 'Administrador do Postgres',
		description: 'O usuário de administração do Postgres sem superusuário: o que ele pode, como uma instalação antiga é rebaixada e como fazer à mão.',
		order: 4,
		sections: ['Administrador do Postgres sem superusuário'],
	},
	{
		source: 'TEMAS.md',
		out: 'guides/create-a-theme.md',
		title: 'Criar um tema',
		description: 'Do tema de exemplo ao seu tema salvo, com prévia na tela, herança de um tema embutido e o que fazer quando um tema é recusado.',
		order: 3,
		sections: ['#preamble', 'Onde fica o seu tema', 'Herança', 'Como testar', 'Tema recusado'],
	},
	{
		source: 'TEMAS.md',
		out: 'reference/theme-file.md',
		title: 'O arquivo tema.yaml',
		description: 'Referência de cada campo do tema.yaml, dos valores aceitos, dos limites e de como o tema padrão da instalação é escolhido.',
		order: 3,
		sections: ['O arquivo `tema.yaml`, campo a campo', 'Limites', 'Tema padrão da instalação'],
	},
	{
		source: 'PACOTES.md',
		out: 'guides/extend-a-package.md',
		title: 'Estender um pacote com código',
		description: 'O formato mais antigo de extensão, por código, para ambientes de operações: inventário, sensores, ferramentas de leitura e ações com travas.',
		order: 4,
		sections: [
			'Extensão por código (formato mais antigo)',
			'Pontos de encaixe (todos opcionais)',
			'Nomes de cluster (`nomes:` no `.atlas/pacote.yaml`)',
			'Regras',
			'Testes',
		],
	},
	{
		source: 'PACOTES.md',
		out: 'guides/requests-between-packages.md',
		title: 'Pedidos entre pacotes',
		description: 'Um pacote pede algo a outro pelo Mensageiro, com uma pessoa aprovando cada passo e o caminho aberto pelo administrador nos dois lados.',
		order: 5,
		sections: ['Pedidos entre pacotes (Mensageiro)'],
	},
];

/** Sections deliberately left out, with the page of the site that covers them. */
export const SKIP = {
	'INSTALAR.md': { 'Segurança, em uma lista': 'covered by reference/security-model, a site page' },
	'PACOTES.md': { 'O pacote de hoje: uma pasta de projeto': 'covered by concepts/package, a site page' },
};

/** Splits Markdown into the preamble and H2 sections, ignoring fenced code. */
export function splitSections(md) {
	const sections = new Map([['#preamble', []]]);
	let current = '#preamble';
	let fence = null;
	for (const line of md.split('\n')) {
		const f = line.match(/^\s*(`{3,}|~{3,})/);
		if (f) fence = fence === null ? f[1][0] : fence === f[1][0] ? null : fence;
		if (fence === null && /^# /.test(line)) continue; // the H1 becomes the page title
		const h2 = fence === null && line.match(/^## (.+?)\s*$/);
		if (h2) {
			current = h2[1];
			if (sections.has(current)) throw new Error(`duplicate heading "## ${current}"`);
			sections.set(current, []);
		}
		sections.get(current).push(line);
	}
	return new Map([...sections].map(([k, v]) => [k, v.join('\n').trim()]));
}

/** Rewrites links that were relative to docs/ so they work on the site. */
export function rewriteLinks(md, sourceFile, pageFor) {
	return md.replace(/(!?)\]\((?!https?:|mailto:|#|\/|@)([^)\s]+)\)/g, (_, bang, target) => {
		const [path, anchor = ''] = target.split('#');
		const clean = posix.normalize(path).replace(/^\.\//, '');
		if (clean.startsWith('assets/')) return `${bang}](@assets/${clean.slice('assets/'.length)}${anchor ? '#' + anchor : ''})`;
		const page = pageFor(clean);
		if (page) return `${bang}](/pt-br/docs/${page}/${anchor ? '#' + anchor : ''})`;
		const fromRoot = posix.normalize(posix.join('docs', posix.dirname(sourceFile), clean));
		return `${bang}](${REPO_URL}/blob/main/${fromRoot}${anchor ? '#' + anchor : ''})`;
	});
}

function frontmatter(page) {
	const q = (s) => JSON.stringify(s);
	return [
		'---',
		`title: ${q(page.title)}`,
		`description: ${q(page.description)}`,
		`editUrl: ${q(`${REPO_URL}/edit/main/docs/${page.source}`)}`,
		`sourceFile: ${q(`docs/${page.source}`)}`,
		'sidebar:',
		`  order: ${page.order}`,
		'---',
		'',
		`<!-- Generated from docs/${page.source} by site/scripts/import-docs.mjs. Edit the source, not this file. -->`,
		'',
	].join('\n');
}

export function buildPages(read = (f) => readFileSync(join(REPO, 'docs', f), 'utf8')) {
	const bySource = new Map();
	for (const p of PAGES) bySource.set(p.source, splitSections(read(p.source)));

	// Every H2 must be used or skipped; every mapped heading must exist.
	for (const [source, sections] of bySource) {
		const used = new Set(PAGES.filter((p) => p.source === source).flatMap((p) => p.sections));
		const skipped = SKIP[source] || {};
		for (const h of sections.keys()) {
			if (h === '#preamble' && !sections.get(h)) continue;
			if (!used.has(h) && !(h in skipped))
				throw new Error(`docs/${source}: section "## ${h}" is not mapped to a page in import-docs.mjs (add it to PAGES or SKIP)`);
		}
		for (const h of used) if (!sections.has(h)) throw new Error(`docs/${source}: section "## ${h}" no longer exists`);
	}

	const firstPage = (file) => PAGES.find((p) => p.source === file)?.out.replace(/\.md$/, '');
	return PAGES.map((page) => {
		const sections = bySource.get(page.source);
		const single = page.sections.length === 1;
		const body = page.sections
			.map((h) => {
				const text = sections.get(h);
				// A page made of one section drops its H2: the page title replaces it.
				return single ? text.replace(/^## .+\n+/, '') : text;
			})
			.filter(Boolean)
			.join('\n\n');
		const md = rewriteLinks(body, page.source, firstPage);
		return { out: page.out, content: frontmatter(page) + md + '\n' };
	});
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const pages = buildPages();
	for (const p of pages) {
		const file = join(OUT, p.out);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, p.content);
	}
	console.log(`import-docs: ${pages.length} pt-BR pages generated from docs/`);
}
