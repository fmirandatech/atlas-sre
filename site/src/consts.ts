// Shared constants for the site. The public URL comes from SITE_URL at build
// time; the fallback is the project's public domain.
export const SITE_URL = (process.env.SITE_URL || 'https://atlas.postbridges.io').replace(/\/+$/, '');

export const REPO_URL = 'https://github.com/fmirandatech/atlas-sre';
export const REPO_RAW = `${REPO_URL}/raw/main`;

export const PROJECT_NAME = 'Atlas SRE';

export const DESCRIPTION = {
	en: 'A command bridge for your AI agents: you are the tech lead, they are the crew. Atlas SRE is a local web interface to dispatch missions to Claude Code agents, answer their permission requests as cards, and keep an audit trail of everything they did.',
	'pt-br':
		'Uma ponte de comando para os seus agentes de IA: você é o líder técnico, eles são a equipe. O Atlas SRE é uma interface web local para despachar missões a agentes do Claude Code, responder aos pedidos de permissão como cartões e guardar a trilha de tudo o que eles fizeram.',
} as const;

/** The project's community (chat, events, help). */
export const COMMUNITY_URL = 'https://latente.aivertice.ai/';
export const COMMUNITY_NAME = 'Latente';

// TODO(owner): donation links are postponed. Empty links are hidden.
export const SPONSOR_URL = '';
export const CHANGELOG_URL = ''; // e.g. `${REPO_URL}/blob/main/CHANGELOG.md` once it exists

/** Public contact for the project (site footer and security reports). */
export const CONTACT_EMAIL = 'atlas@postbridges.io';
