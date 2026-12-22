// Landing page copy, one object per language. Facts come only from the
// README, CLAUDE.md and docs/: do not add features here that the code lacks.

export type Lang = 'en' | 'pt-br';

export interface Faq {
	q: string;
	a: string; // plain text, also used in the FAQPage JSON-LD
	link?: { href: string; label: string };
}

export interface LandingCopy {
	htmlLang: string;
	title: string;
	description: string;
	skip: string;
	nav: { docs: string; security: string; faq: string; github: string; langLabel: string };
	hero: {
		h1: string;
		lede: string;
		badges: string[];
		card: {
			title: string;
			body: string;
			copy: string;
			copied: string;
			tags: string[];
			when: string;
			install: string;
			docs: string;
			star: string;
			note: string;
		};
		shotAlt: string;
		shotCaption: string;
	};
	problem: { h2: string; items: string[]; answer: string };
	demo: { h2: string; alt: string; caption: string };
	pillars: {
		h2: string;
		items: { title: string; body: string; alt: string; shot: 'central' | 'missao' | 'trilha' | null; link: string }[];
	};
	security: {
		h2: string;
		lede: string;
		facts: { title: string; body: string }[];
		gateTitle: string;
		gateIntro: string;
		gateHead: [string, string];
		gate: [string, string][];
		sandbox: string;
		more: string;
	};
	how: { h2: string; lede: string; more: string };
	diagram: {
		title: string;
		desc: string;
		you: string;
		machine: string;
		entrance: [string, string, string];
		accounts: [string, string];
		pkg: string;
		web: [string, string];
		core: [string, string, string];
		db: [string, string];
		agent: [string, string, string];
		tools: [string, string, string];
		model: [string, string, string];
		dispatches: string;
		asks: string;
		uses: string;
	};
	start: {
		h2: string;
		steps: { title: string; body: string; code?: string }[];
		more: string;
	};
	themes: { h2: string; body: string; alt: string; more: string };
	status: { h2: string; body: string; nextTitle: string; next: string[]; milestones: string; roadmap: string };
	faq: { h2: string; items: Faq[] };
	footer: {
		tagline: string;
		project: string;
		community: string;
		discussions: string;
		issues: string;
		security: string;
		contact: string;
		license: string;
		changelog: string;
		sponsor: string;
		agents: string;
		independent: string;
	};
}

const REPO = 'https://github.com/fmirandatech/atlas-sre';

export const landing: Record<Lang, LandingCopy> = {
	en: {
		htmlLang: 'en',
		title: 'Atlas SRE: a command bridge for your AI agents',
		description:
			'Atlas SRE is a local, open-source web interface to dispatch missions to Claude Code agents, answer their permission requests as cards, and keep an audit trail of everything they did. Linux, Apache-2.0, beta.',
		skip: 'Skip to content',
		nav: { docs: 'Docs', security: 'Security', faq: 'FAQ', github: 'GitHub', langLabel: 'Language' },
		hero: {
			h1: 'A command bridge for your AI agents',
			lede: 'You are the tech lead, they are the crew. Atlas SRE is a local web interface where you dispatch missions to Claude Code agents, answer their permission requests as cards, and keep a trail of everything they did.',
			badges: ['Apache-2.0', 'Linux + systemd', 'Beta'],
			card: {
				title: 'Approval request: install Atlas SRE on this machine',
				body: 'Downloads Atlas into ~/atlas-sre and runs its installer. It asks for sudo once, to install and start Postgres.',
				copy: 'Copy',
				copied: 'Copied',
				tags: ['your machine', '127.0.0.1'],
				when: 'requested just now',
				install: 'Install',
				docs: 'Read the docs',
				star: 'Star on GitHub',
				note: 'Running it again is safe: it updates and picks up where it stopped.',
				readScript: 'Read the script first',
			},
			shotAlt: 'The Atlas home screen: the crew at the top, missions in progress, and a permission request waiting for an answer',
			shotCaption: 'Central, the home screen: the crew on top, a request waiting for you, missions running and CI on the main branch. The interface is in Brazilian Portuguese.',
		},
		problem: {
			h2: 'One agent in a terminal is fine. Five across three projects are not.',
			items: [
				'Permission prompts pile up in terminals you are not looking at.',
				'Nobody remembers which agent changed what.',
				'One project’s credentials sit one cd away from another’s.',
			],
			answer: 'Atlas does not replace the agent. It gives it a bridge: a place where you see what each agent is doing, answer what it asks, and read back what it did.',
		},
		demo: {
			h2: 'A short tour',
			alt: 'A short tour: the home screen, starting a mission, approving a permission request, the audit trail and switching themes',
			caption: 'The home screen, starting a mission, approving a permission request, the trail, and switching themes.',
		},
		pillars: {
			h2: 'What changes when agents have a bridge',
			items: [
				{
					title: 'A crew instead of a prompt',
					body: 'Each project has named agents with a job and a ceiling on how much freedom they can ever get. Eleven ready-made agents (implementer, reviewer, tests, pipeline watcher, security auditor and others) are suggested by your role, and the agents already in the project’s .claude/agents join as they are.',
					alt: 'Central: the home screen for a developer role, with pull request, CI and sprint panels',
					shot: 'central',
					link: '/docs/concepts/crew/',
				},
				{
					title: 'Permissions where you can see them',
					body: 'What Claude Code would ask in the terminal shows up as a card in the browser, with the full command or the diff. Allow once, allow always in this package, or deny with a reason that goes back to the agent.',
					alt: 'A mission: the conversation with the agent, the tools it used and a permission card',
					shot: 'missao',
					link: '/docs/concepts/permission-card/',
				},
				{
					title: 'A trail of everything',
					body: 'Every command, edit, read, search and permission decision is recorded per mission, with the account that answered. Filter by period, type and text, and export CSV or JSON.',
					alt: 'The trail screen, filtered by period and type, with export buttons',
					shot: 'trilha',
					link: '/docs/concepts/trail/',
				},
				// TODO(screenshot): Configuração › Pacotes with two or three made-up packages
				// and their services (test VM). Until then this pillar has no image.
				{
					title: 'Isolation between projects',
					body: 'Each project is a package with its own processes, Postgres database, credentials and working folder. A mission in one package only sees that package. Agents that write code work in a git worktree on a new branch, never in your checkout.',
					alt: '',
					shot: null,
					link: '/docs/concepts/package/',
				},
			],
		},
		security: {
			h2: 'What it will and will not do on your machine',
			lede: 'Atlas hands real tools to an AI agent. These are the limits it keeps, by default and in writing.',
			facts: [
				{
					title: 'Bound to 127.0.0.1',
					body: 'Every service listens only on the local machine. The entrance refuses another address unless an https origin is configured, so reaching it from elsewhere means a TLS proxy in front.',
				},
				{
					title: 'Your subscription token stays yours',
					body: 'Atlas never asks for your Claude password and does not read, store or forward the Claude Code subscription token. It checks that a login exists and lets the SDK use it.',
				},
				{
					title: 'No telemetry, no shortcut around you',
					body: 'Atlas sends nothing home. The answer to a permission card always comes from a person; there is no path that answers for you.',
				},
			],
			gateTitle: 'The infrastructure gate',
			gateIntro: 'Atlas’s own infrastructure tools, running a command over SSH or an action from a catalog, go through a stricter gate:',
			gateHead: ['When', 'Atlas'],
			gate: [
				['First access to a target in a mission', 'asks for authorization'],
				['A command that changes something', 'asks, every time'],
				['A destructive command', 'denies it'],
				['A protected target', 'accepts no change'],
				['A target outside the inventory', 'treats it as production'],
				['The action executor', 'starts in shadow mode and only records what it would do'],
			],
			sandbox: 'It is not a sandbox. Agents run as your user, and the permission rules are what stand between them and the rest of your files.',
			more: 'Read the security model',
		},
		how: {
			h2: 'How it works',
			lede: 'One entrance you open in the browser, one isolated package per project, and an agent that runs in the project folder the way Claude Code would in your terminal: same CLAUDE.md, skills, hooks and permission rules.',
			more: 'The parts, one by one',
		},
		diagram: {
			title: 'Atlas SRE architecture',
			desc: 'You open the entrance in the browser. On your machine, where every service binds to 127.0.0.1, the entrance forwards to a package. Each package has atlas-web, atlas-core, its own database, and an agent that runs in the project folder, uses native tools and asks atlas-core for permission. The agent talks to the model provider.',
			you: 'You, in the browser',
			machine: 'Your machine: every service binds to 127.0.0.1',
			entrance: ['atlas-entrada', 'one address, port 8780', 'login, accounts, routing'],
			accounts: ['accounts and', 'preferences'],
			pkg: 'A package: one project folder, isolated from the others',
			web: ['atlas-web', 'interface and read views'],
			core: ['atlas-core', 'missions, permission cards,', 'crew, trail'],
			db: ['this package’s', 'Postgres database'],
			agent: ['Agent', 'Claude Agent SDK, in', 'the project folder'],
			tools: ['Native tools', 'terminal, read, edit, search', 'Atlas MCP, .mcp.json'],
			model: ['Model provider', 'your Claude login', 'or API key'],
			dispatches: 'dispatches',
			asks: 'asks permission',
			uses: 'uses',
		},
		start: {
			h2: 'Start in three steps',
			steps: [
				{
					title: 'Check what you need',
					body: 'Linux with systemd and apt, dnf or pacman; git and curl; sudo once; and access to a Claude model, either a Claude Code login on the machine or an Anthropic API key.',
				},
				{
					title: 'Run the installer',
					body: 'It installs Node 24 for your user, Postgres if missing, generated passwords you never see, and the services.',
					code: 'curl -fsSL https://atlas.postbridges.io/install.sh | bash',
				},
				{
					title: 'Open localhost:8780 and meet the Copilot',
					body: 'Create the administrator account, pick your role, connect your agent. The Copilot offers to turn a project folder into your first package and assemble a crew, and every change waits for your confirmation.',
				},
			],
			more: 'Full install guide',
		},
		themes: {
			h2: 'Two looks built in, yours in one YAML file',
			body: 'A theme changes colors, fonts, shapes, motion, icons and the names of the areas: the default Atlas look, or the ship console, where the home screen becomes the bridge. Themes are declarative only, with no CSS, scripts or URLs, so a theme can change how Atlas looks but never what it does.',
			alt: 'The same screen side by side in the default theme and in the ship console theme',
			more: 'Create a theme',
		},
		status: {
			h2: 'Where it stands',
			body: 'Atlas is in beta. It runs on Linux with systemd, the interface and most of the documentation are in Brazilian Portuguese, and Claude Code is the engine behind every mission. It is a young project, built in the open.',
			nextTitle: 'Planned, with no promised dates:',
			next: [
				'OpenAI Codex as a second engine, with the same permission cards',
				'macOS and Windows, most likely through containers',
				'a one-line install',
				'single sign-on and a second factor at the entrance',
				'Jira and Linear as sources for the sprint panel',
				'an English interface',
			],
			milestones: 'Milestones on GitHub',
			roadmap: 'Full roadmap',
		},
		faq: {
			h2: 'Questions',
			items: [
				{
					q: 'Does it work with agents other than Claude Code?',
					a: 'Not yet. Every mission runs the Claude Agent SDK, which also covers Claude on Bedrock or Vertex. OpenAI Codex is planned as a second engine with the same permission cards. An experimental engine for other providers is in the code, but it does not use the native tools yet.',
				},
				{
					q: 'Does it run on macOS or Windows?',
					a: 'No. Atlas needs Linux with systemd today. macOS and Windows are on the roadmap, most likely through containers.',
				},
				{
					q: 'Do I need an API key?',
					a: 'No. If Claude Code is logged in on the machine, Atlas detects the login and uses it through the SDK. You can paste an Anthropic API key instead, or use Claude on Bedrock or Vertex declared in the package folder.',
				},
				{
					q: 'What is stored, and where?',
					a: 'Configuration and generated credentials live in ~/.config/atlas, readable only by your user. Each package has its own Postgres database with its missions and trail, and the package settings and crew live in the project folder under .atlas/. Atlas has no telemetry.',
					link: { href: '/docs/reference/files-and-services/', label: 'Files and services' },
				},
				{
					q: 'Can I expose it on my network?',
					a: 'Yes, behind a TLS proxy. By default everything listens on 127.0.0.1, and the entrance refuses another address without an https origin. The docs cover a local network, a server with a domain and a proxy on another machine. There is no single sign-on or second factor yet.',
					link: { href: '/docs/guides/remote-access/', label: 'Access from other devices' },
				},
				{
					q: 'Is a package a sandbox?',
					a: 'No. A package has its own processes, database, credentials and folder, but the agent runs as your user. The permission rules, yours and the folder’s, are what stand between the agent and the rest of your files.',
				},
				{
					q: 'Is the interface available in English?',
					a: 'Not yet. The interface is in Brazilian Portuguese; the English documentation gives the on-screen name of each area. An English interface is on the roadmap.',
				},
			],
		},
		footer: {
			tagline: 'A command bridge for your AI agents.',
			project: 'Project',
			community: 'Community',
			communityLink: 'Community chat',
			discussions: 'Discussions',
			issues: 'Issues',
			security: 'Security policy',
			contact: 'Contact',
			license: 'Apache-2.0 license',
			changelog: 'Changelog',
			sponsor: 'Sponsor',
			agents: 'llms.txt for agents',
			independent: 'Atlas SRE is an independent project. It is not affiliated with or endorsed by Anthropic or any other company named here.',
		},
	},

	'pt-br': {
		htmlLang: 'pt-BR',
		title: 'Atlas SRE: uma ponte de comando para os seus agentes de IA',
		description:
			'O Atlas SRE é uma interface web local e de código aberto para despachar missões a agentes do Claude Code, responder aos pedidos de permissão como cartões e guardar a trilha de tudo o que eles fizeram. Linux, Apache-2.0, beta.',
		skip: 'Pular para o conteúdo',
		nav: { docs: 'Documentação', security: 'Segurança', faq: 'Perguntas', github: 'GitHub', langLabel: 'Idioma' },
		hero: {
			h1: 'Uma ponte de comando para os seus agentes de IA',
			lede: 'Você é o líder técnico, eles são a equipe. O Atlas SRE é uma interface web local em que você despacha missões para agentes do Claude Code, responde aos pedidos de permissão como cartões e guarda a trilha de tudo o que eles fizeram.',
			badges: ['Apache-2.0', 'Linux + systemd', 'Beta'],
			card: {
				title: 'Pedido de aprovação: instalar o Atlas SRE nesta máquina',
				body: 'Baixa o Atlas em ~/atlas-sre e roda o instalador. Ele pede sudo uma vez, para instalar e ligar o Postgres.',
				copy: 'Copiar',
				copied: 'Copiado',
				tags: ['a sua máquina', '127.0.0.1'],
				when: 'pedido agora',
				install: 'Instalar',
				docs: 'Ler a documentação',
				star: 'Dar estrela no GitHub',
				note: 'Rodar de novo é seguro: ele atualiza e continua de onde parou.',
				readScript: 'Ler o script antes',
			},
			shotAlt: 'A tela inicial do Atlas: a equipe no topo, as missões em andamento e um pedido de permissão esperando resposta',
			shotCaption: 'A Central, tela inicial: a equipe no topo, um pedido aguardando você, as missões rodando e o CI do branch principal.',
		},
		problem: {
			h2: 'Um agente no terminal funciona. Cinco, em três projetos, não.',
			items: [
				'Os pedidos de permissão se acumulam em terminais que você não está olhando.',
				'Ninguém lembra qual agente mudou o quê.',
				'As credenciais de um projeto ficam a um cd das de outro.',
			],
			answer: 'O Atlas não substitui o agente. Ele dá ao agente uma ponte: um lugar em que você vê o que cada um está fazendo, responde ao que ele pergunta e lê depois o que ele fez.',
		},
		demo: {
			h2: 'Um passeio curto',
			alt: 'Um passeio curto: a tela inicial, iniciar uma missão, aprovar um pedido de permissão, a trilha e a troca de tema',
			caption: 'A tela inicial, iniciar uma missão, aprovar um pedido de permissão, a trilha e a troca de tema.',
		},
		pillars: {
			h2: 'O que muda quando os agentes têm uma ponte',
			items: [
				{
					title: 'Uma equipe no lugar de um prompt',
					body: 'Cada projeto tem agentes com nome, cargo e um teto para a liberdade que podem receber. Onze agentes prontos (implementador, revisor, testes, vigia de pipeline, auditor de segurança e outros) são sugeridos pelo seu papel, e os agentes que já estão no .claude/agents do projeto entram como estão.',
					alt: 'Central: a tela inicial de um papel de desenvolvimento, com os painéis de pull requests, CI e sprint',
					shot: 'central',
					link: '/pt-br/docs/concepts/crew/',
				},
				{
					title: 'Permissões onde você enxerga',
					body: 'O que o Claude Code perguntaria no terminal vira um cartão no navegador, com o comando completo ou a diferença da edição. Permita uma vez, permita sempre neste pacote, ou negue com um motivo que volta ao agente.',
					alt: 'Uma missão: a conversa com o agente, as ferramentas que ele usou e um cartão de permissão',
					shot: 'missao',
					link: '/pt-br/docs/concepts/permission-card/',
				},
				{
					title: 'Uma trilha de tudo',
					body: 'Cada comando, edição, leitura, busca e decisão de permissão fica registrado por missão, com a conta que respondeu. Filtre por período, tipo e texto, e exporte em CSV ou JSON.',
					alt: 'A tela Trilha, filtrada por período e tipo, com os botões de exportar',
					shot: 'trilha',
					link: '/pt-br/docs/concepts/trail/',
				},
				// TODO(screenshot): same capture as the English pillar above.
				{
					title: 'Isolamento entre projetos',
					body: 'Cada projeto é um pacote, com processos, banco Postgres, credenciais e pasta de trabalho próprios. Uma missão de um pacote só enxerga aquele pacote. Os agentes que escrevem código trabalham num git worktree, num branch novo, nunca na sua pasta.',
					alt: '',
					shot: null,
					link: '/pt-br/docs/concepts/package/',
				},
			],
		},
		security: {
			h2: 'O que ele faz e o que não faz na sua máquina',
			lede: 'O Atlas entrega ferramentas de verdade a um agente de IA. Estes são os limites que ele mantém, por padrão e por escrito.',
			facts: [
				{
					title: 'Preso a 127.0.0.1',
					body: 'Todo serviço escuta só na própria máquina. A entrada se recusa a usar outro endereço sem uma origem https configurada; para chegar de outro lugar, é preciso um proxy com TLS na frente.',
				},
				{
					title: 'O seu token de assinatura continua seu',
					body: 'O Atlas nunca pede a senha do Claude e não lê, não guarda e não repassa o token de assinatura do Claude Code. Ele confere que existe um login e deixa o SDK usá-lo.',
				},
				{
					title: 'Sem telemetria, sem atalho por cima de você',
					body: 'O Atlas não manda nada para fora por conta própria. A resposta a um cartão de permissão é sempre de uma pessoa; não existe caminho que responda por você.',
				},
			],
			gateTitle: 'O portão de infraestrutura',
			gateIntro: 'As ferramentas de infraestrutura do próprio Atlas, rodar um comando por SSH ou uma ação do catálogo, passam por um portão mais rígido:',
			gateHead: ['Quando', 'O Atlas'],
			gate: [
				['Primeiro acesso a um alvo numa missão', 'pede autorização'],
				['Comando que muda alguma coisa', 'pede, sempre'],
				['Comando destrutivo', 'nega'],
				['Alvo protegido', 'não aceita mudança'],
				['Alvo fora do inventário', 'conta como produção'],
				['O executor de ações', 'começa em modo sombra e só registra o que faria'],
			],
			sandbox: 'Não é um sandbox. Os agentes rodam com o seu usuário, e as regras de permissão são o que fica entre eles e o resto dos seus arquivos.',
			more: 'Ler o modelo de segurança',
		},
		how: {
			h2: 'Como funciona',
			lede: 'Uma entrada que você abre no navegador, um pacote isolado por projeto e um agente que roda na pasta do projeto como o Claude Code rodaria no seu terminal: o mesmo CLAUDE.md, as mesmas skills, hooks e regras de permissão.',
			more: 'As peças, uma a uma',
		},
		diagram: {
			title: 'Arquitetura do Atlas SRE',
			desc: 'Você abre a entrada no navegador. Na sua máquina, onde todo serviço escuta em 127.0.0.1, a entrada repassa a um pacote. Cada pacote tem atlas-web, atlas-core, o próprio banco e um agente que roda na pasta do projeto, usa as ferramentas nativas e pede permissão ao atlas-core. O agente fala com o provedor do modelo.',
			you: 'Você, no navegador',
			machine: 'A sua máquina: todo serviço escuta em 127.0.0.1',
			entrance: ['atlas-entrada', 'endereço único, porta 8780', 'login, contas, repasse'],
			accounts: ['contas e', 'preferências'],
			pkg: 'Um pacote: uma pasta de projeto, isolada das outras',
			web: ['atlas-web', 'interface e leituras'],
			core: ['atlas-core', 'missões, cartões,', 'equipe, trilha'],
			db: ['o banco Postgres', 'deste pacote'],
			agent: ['Agente', 'Claude Agent SDK, na', 'pasta do projeto'],
			tools: ['Ferramentas nativas', 'terminal, ler, editar, buscar', 'MCP do Atlas, .mcp.json'],
			model: ['Provedor do modelo', 'o seu login do Claude', 'ou a chave da API'],
			dispatches: 'despacha',
			asks: 'pede permissão',
			uses: 'usa',
		},
		start: {
			h2: 'Comece em três passos',
			steps: [
				{
					title: 'Confira o que precisa',
					body: 'Linux com systemd e apt, dnf ou pacman; git e curl; sudo uma vez; e acesso a um modelo Claude, pelo login do Claude Code na máquina ou por uma chave da API da Anthropic.',
				},
				{
					title: 'Rode o instalador',
					body: 'Ele instala o Node 24 para o seu usuário, o Postgres se faltar, senhas geradas que você nunca vê, e os serviços.',
					code: 'curl -fsSL https://atlas.postbridges.io/install.sh | bash',
				},
				{
					title: 'Abra localhost:8780 e conheça o Copiloto',
					body: 'Crie a conta de administrador, escolha o seu papel e conecte o seu agente. O Copiloto oferece transformar uma pasta de projeto no seu primeiro pacote e montar uma equipe, e toda mudança espera a sua confirmação.',
				},
			],
			more: 'Guia completo de instalação',
		},
		themes: {
			h2: 'Dois visuais embutidos, e o seu num arquivo YAML',
			body: 'Um tema muda cores, fontes, formas, movimento, ícones e os nomes das áreas: o visual padrão do Atlas, ou o console de bordo, em que a tela inicial vira a Ponte. Tema é só declarativo, sem CSS, script nem endereço: muda como o Atlas aparece, nunca o que ele faz.',
			alt: 'A mesma tela lado a lado no tema padrão e no tema de console de bordo',
			more: 'Criar um tema',
		},
		status: {
			h2: 'Em que pé está',
			body: 'O Atlas está em beta. Roda em Linux com systemd, a interface e a documentação estão em português do Brasil, e o Claude Code é o motor de toda missão. É um projeto novo, feito às claras.',
			nextTitle: 'Planejado, sem data prometida:',
			next: [
				'o OpenAI Codex como segundo motor, com os mesmos cartões de permissão',
				'macOS e Windows, provavelmente por contêineres',
				'instalação em uma linha',
				'login único e segundo fator na entrada',
				'Jira e Linear como fontes do painel de sprint',
				'interface em inglês',
			],
			milestones: 'Milestones no GitHub',
			roadmap: 'Roteiro completo',
		},
		faq: {
			h2: 'Perguntas',
			items: [
				{
					q: 'Funciona com outros agentes além do Claude Code?',
					a: 'Ainda não. Toda missão roda o Claude Agent SDK, que também atende o Claude no Bedrock ou no Vertex. O OpenAI Codex está planejado como segundo motor, com os mesmos cartões de permissão. Um motor experimental para outros provedores está no código, mas ainda não usa as ferramentas nativas.',
				},
				{
					q: 'Roda no macOS ou no Windows?',
					a: 'Não. Hoje o Atlas precisa de Linux com systemd. macOS e Windows estão no roteiro, provavelmente por contêineres.',
				},
				{
					q: 'Preciso de uma chave da API?',
					a: 'Não. Se o Claude Code tem login na máquina, o Atlas detecta o login e o usa pelo SDK. Você também pode colar uma chave da API da Anthropic, ou usar o Claude no Bedrock ou no Vertex, declarado na pasta do pacote.',
				},
				{
					q: 'O que fica salvo, e onde?',
					a: 'A configuração e as credenciais geradas ficam em ~/.config/atlas, legíveis só pelo seu usuário. Cada pacote tem o seu banco Postgres, com as missões e a trilha, e as definições e a equipe do pacote ficam na pasta do projeto, em .atlas/. O Atlas não tem telemetria.',
					link: { href: '/pt-br/docs/reference/files-and-services/', label: 'Onde fica cada coisa' },
				},
				{
					q: 'Posso expor o Atlas na minha rede?',
					a: 'Pode, atrás de um proxy com TLS. Por padrão tudo escuta em 127.0.0.1, e a entrada se recusa a usar outro endereço sem uma origem https. A documentação cobre a rede local, um servidor com domínio e um proxy em outra máquina. Ainda não há login único nem segundo fator.',
					link: { href: '/pt-br/docs/guides/remote-access/', label: 'Acesso de outros aparelhos' },
				},
				{
					q: 'Um pacote é um sandbox?',
					a: 'Não. O pacote tem processos, banco, credenciais e pasta próprios, mas o agente roda com o seu usuário. As regras de permissão, as suas e as da pasta, são o que fica entre o agente e o resto dos seus arquivos.',
				},
				{
					q: 'A interface existe em inglês?',
					a: 'Ainda não. A interface está em português do Brasil, e a documentação em inglês dá o nome de cada área como aparece na tela. A interface em inglês está no roteiro.',
				},
			],
		},
		footer: {
			tagline: 'Uma ponte de comando para os seus agentes de IA.',
			project: 'Projeto',
			community: 'Comunidade',
			communityLink: 'Comunidade',
			discussions: 'Discussions',
			issues: 'Issues',
			security: 'Política de segurança',
			contact: 'Contato',
			license: 'Licença Apache-2.0',
			changelog: 'Notas de versão',
			sponsor: 'Apoiar',
			agents: 'llms.txt para agentes',
			independent: 'O Atlas SRE é um projeto independente. Não é afiliado nem endossado pela Anthropic nem por nenhuma outra empresa citada aqui.',
		},
	},
};

export const links = {
	repo: REPO,
	discussions: `${REPO}/discussions`,
	issues: `${REPO}/issues`,
	milestones: `${REPO}/milestones`,
	security: `${REPO}/blob/main/SECURITY.md`,
	license: `${REPO}/blob/main/LICENSE`,
	roadmapEn: `${REPO}#roadmap`,
	roadmapPt: `${REPO}/blob/main/README.pt-BR.md#roteiro`,
};
