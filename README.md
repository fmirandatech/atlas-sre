<div align="center">

# Atlas SRE

**A command bridge for your AI agents: you are the tech lead, they are the crew.**

Atlas SRE (Atlas, for short) is a local web interface where engineers dispatch missions to a team of coding and operations agents, answer their permission requests, and keep an audit trail of everything they did. It runs on your machine, with Claude Code as the engine.

[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-22.18%2B-3c873a)](docs/INSTALAR.md)
[![Platform](https://img.shields.io/badge/platform-Linux%20%2B%20systemd-informational)](#quick-start)
[![Status](https://img.shields.io/badge/status-beta-orange)](#roadmap)

**English** · [Português (Brasil)](README.pt-BR.md)

<img src="docs/assets/hero.png" alt="The Atlas home screen: the crew at the top, missions in progress, and a permission request waiting for an answer" width="900">

</div>

> [!NOTE]
> Atlas is in beta. The interface and most of the documentation are in Brazilian Portuguese today. This README gives the on-screen name of each area next to its English meaning.

## Why Atlas

A coding agent in a terminal is great for one task in one project. The trouble starts when you have several agents across several projects: permission prompts pile up in terminals you are not looking at, nobody remembers which agent changed what, and one project's credentials sit one `cd` away from another's.

Atlas does not replace the agent. It gives it a bridge:

- **A crew instead of a prompt.** Each project has named agents with a job and a ceiling on how much freedom they can ever get.
- **Permissions where you can see them.** What Claude Code would ask in the terminal shows up as a card in the browser, with the full command or the diff.
- **A trail of everything.** Every command, edit, read, search and permission decision is recorded per mission, searchable and exportable.
- **Isolation between projects.** Each project is a *package* with its own processes, database, credentials and working folder.

## What it looks like

<p align="center"><img src="docs/assets/demo.gif" alt="A short tour: the home screen, starting a mission, approving a permission request, the audit trail and switching themes" width="820"></p>

| | |
|---|---|
| <img src="docs/assets/central.png" alt="Central: the home screen, with panels chosen by your role" width="440"> | <img src="docs/assets/missao.png" alt="A mission: the conversation with the agent, the tools it used and a permission card" width="440"> |
| **Central** (home): panels picked by your role, editable. | **Missão** (mission): live conversation, tools used, permission cards. |
| <img src="docs/assets/trilha.png" alt="Trilha: the audit trail, filtered by period and type, with export buttons" width="440"> | <img src="docs/assets/temas.png" alt="The same screen in the default theme and in the ship console theme" width="440"> |
| **Trilha** (trail): what the agents did, with filters and export. | **Temas** (themes): the default look and the ship console. |

## Quick start

**You need:**

- Linux with systemd, and `apt`, `dnf` or `pacman` (the installer uses one of them to install Postgres);
- `git` and `curl`;
- `sudo`, asked once, to install and start Postgres and to keep your user services running after you log out;
- access to a Claude model: a [Claude Code](https://code.claude.com/docs/en/quickstart) login on this machine, or an Anthropic API key.

macOS and Windows are not supported yet (see the [roadmap](#roadmap)).

```bash
git clone https://github.com/fmirandatech/atlas-sre.git
cd atlas-sre
./instalar.sh
```

The installer says what it is doing at each step. It installs Node 24 for your user (through [mise](https://mise.jdx.dev)), installs Postgres if it is missing, creates a Postgres admin role for Atlas with generated passwords (you never type or see one), builds the interface and starts the services. Running it again is safe: it picks up where it stopped.

Then open **http://localhost:8780** and follow the first-access screens:

1. **Create your account.** The first one is the administrator.
2. **Pick your role** (DevOps/SRE, developer, tech lead, architect, manager or other). It decides what your home screen starts with.
3. **Connect your agent.** Atlas detects the Claude Code login on the machine and tests the connection, or you paste an API key.
4. **Talk to the Copilot.** A built-in agent that knows Atlas welcomes you and offers to turn one of your project folders (or a repository it clones for you) into your first package, and to assemble a crew for it. Every change it proposes waits for your confirmation on screen. Prefer forms? You can create the package by typing a folder path instead.

From there: open the package, go to **Missões** (missions), pick an agent and ask for something. "Explain this project to me" is a good first mission.

Other ways to install, the configuration files and how to put Atlas behind TLS for other devices: [docs/INSTALAR.md](docs/INSTALAR.md) (in Portuguese).

## How it works

```mermaid
flowchart LR
  you(["You, in the browser"]) --> entrada

  subgraph machine["Your machine: every service binds to 127.0.0.1"]
    entrada["atlas-entrada<br/>one address, port 8780<br/>login, accounts, routing"]
    edb[("accounts and<br/>preferences")]
    entrada --- edb

    subgraph pkg["A package: one project folder, isolated from the others"]
      web["atlas-web<br/>serves the interface<br/>and read views"]
      core["atlas-core<br/>missions, permission cards,<br/>crew, trail"]
      db[("this package's<br/>Postgres database")]
      agent["Agent<br/>Claude Agent SDK,<br/>running in the project folder"]
      tools["Native tools: terminal, read, edit, search<br/>Atlas MCP and the project's .mcp.json"]
      web --> core
      core --- db
      core -->|dispatches| agent
      agent -->|uses| tools
      agent -.->|asks permission| core
    end

    entrada --> web
    entrada --> core
  end

  agent --> model["Model provider<br/>your Claude login or API key"]
```

- **Entrance (`atlas-entrada`).** The only address you open. It handles login and accounts, shows each account only the packages it was granted, and forwards requests to the right package. It executes nothing itself.
- **Package.** A project folder registered in Atlas. Each package gets its own `atlas-core` and `atlas-web` processes, its own Postgres database and user, and its own environment. What Atlas keeps in the folder lives under `.atlas/` (the package settings and the crew).
- **Core (`atlas-core`).** The only process that acts. It queues and runs missions, turns the agent's permission requests into cards, and records events.
- **Agent.** A mission runs the Claude Agent SDK in the package folder, the way Claude Code would run in your terminal there: same `CLAUDE.md`, skills, hooks and permission rules.
- **Trail.** Derived from the mission's events: nothing the agent does through a tool skips it.

## Features

- **Crew per project.** One Markdown file per agent in `.atlas/agentes/`, in the Claude Code agent format plus a job title, a color and a maximum mode. Agents already in the project's `.claude/agents` join the crew as they are. A [catalog](catalogo/agentes) of eleven ready-made agents (implementer, merge request reviewer, tests, documenter, pipeline watcher, security auditor and others) is suggested according to your role.
- **Missions you can steer.** Live stream of what the agent reads, runs and concludes. Send a message mid-mission, interrupt, change the permission mode while it runs, attach files, reference paths with `@`. A cost ceiling and a turn limit per mission guard against loops.
- **Permission modes with plain names.** Ask before changing (default), accept edits, plan only, plan then execute, let the model's classifier decide, or free. An agent's maximum mode caps what any of its missions can get.
- **Permission cards.** Allow once, allow always in this package, or deny with a reason that goes back to the agent. "Always" writes the rule to the folder's `.claude/settings.local.json`, so Claude Code in your terminal follows the same rule.
- **Isolated working copies.** Agents that write code (the implementer and the tests agent) work in a `git worktree` on a new branch, outside your folder. Your checkout, your branch and your uncommitted changes are not touched. The implementer's maximum mode accepts edits but still asks before commands such as a push or opening a merge request, and merging stays with you.
- **Audit trail.** A trail panel in each mission and a trail screen per package, filterable by period, type and text, with CSV and JSON export. Each permission shows which account answered.
- **A home screen per person.** Panels follow your role and can be rearranged; a panel only shows up where the package has data for it. With a GitHub or GitLab remote and the `gh` or `glab` CLI logged in, you get pull requests waiting for your review, your own pull requests, stalled ones, CI on the main branch and the current sprint's issues.
- **Integrations in the open.** For each package, a screen shows the repository and CLI status, where the project tracks work, and which MCP servers the agents receive, with a switch to turn each one off in that package.
- **Accounts.** An administrator and operator accounts that only see the packages granted to them.
- **Requests between packages.** An agent in one package can ask another package for something, even when different people own them. A person approves each step: sending, opening the mission on the other side (with the suggested agent), and releasing the reply, which they can edit and which never carries a secret. The admin opens the path on both sides. See [docs/PACOTES.md](docs/PACOTES.md) (in Portuguese).
- **Atlas from your terminal.** `atlas conectar` links a terminal to your account. An AI CLI with MCP support (Claude Code, Herdr and others) then sees your packages, follows missions, and asks to open one or to send a message to one. Each request becomes a card in Atlas with the full text, and only a person approves it. See [docs/INSTALAR.md](docs/INSTALAR.md) (in Portuguese).
- **Themes.** Two built in, and your own in a YAML file. See [Themes](#themes).
- **Operations extras.** When a package has a source for them, more areas appear: alerts, a CI pipeline watcher, scheduled services, an infrastructure inventory and a 3D map of environments. Packages can also be extended with code; that older format is described in [docs/PACOTES.md](docs/PACOTES.md) (in Portuguese).

## Security and privacy

Atlas hands real tools to an AI agent on your machine. This is what it does and does not do about that.

**What runs where**

- Everything runs on your machine, as your user, as systemd user services. Atlas has no telemetry of its own.
- Every service binds to `127.0.0.1` by default. The entrance refuses to listen on another address unless it is configured with an `https` origin; reaching Atlas from other devices means putting a TLS proxy in front of it ([docs/INSTALAR.md](docs/INSTALAR.md)).
- The entrance requires login. Passwords are stored as scrypt hashes, and the minimum length is 12 characters. There is no single sign-on or second factor yet.

**What Atlas does not read or keep**

- It never asks for your Claude account password, and it does not read, store or forward the Claude Code subscription token. It only checks that a login exists and lets the SDK use it.
- If you choose to paste an API key instead, it is saved in `~/.config/atlas/secrets.env`, readable only by your user, and never sent back to the browser.
- Generated database passwords live in `~/.config/atlas/`, also readable only by your user. Nothing secret belongs in the repository.

**What the agent can reach**

- Agents use the harness's native tools (terminal, read, edit, search) in the package folder, under the harness's own permission rules: yours and the folder's. What those rules do not allow becomes a card for you to answer. In the "free" mode nothing is asked, and the screen says so in red.
- The agent's process starts with a clean environment: a short list of basic variables plus what the package's own `mise` configuration declares. Atlas's internal variables and anything defined in the folder's `.env` files are left out.
- Missions receive Atlas's own MCP server and the ones in the project's `.mcp.json`. MCP servers from your personal Claude Code setup stay out unless you release one for a specific package.
- Package isolation means separate processes, databases, credentials and working folders. One request can cross it: from the Atlas package, the assistant can ask to open a mission in another package your account can see. You approve a card with the package, the agent, the mode and the full text; the assistant gets back only the mission's number and link, and both trails record it. It is not a sandbox: an agent runs as your user, and the permission rules are what stands between it and the rest of your files. Set them with that in mind.
- Atlas's own infrastructure tools (running a command over SSH, running an action from a catalog) keep a stricter gate: the first access to each host in a mission asks, changes always ask, destructive commands are denied, and the action executor starts in shadow mode, where it only records what it would do.

**What leaves your machine**

- Prompts, the files the agent reads and the output of the commands it runs go to your model provider, exactly as they would with Claude Code in a terminal. Your personal `~/.claude/CLAUDE.md`, if you have one, is added to the agent's instructions.
- Once a day, Atlas asks GitHub for the public list of its versions, to tell the administrator about a new one. The request carries nothing about your installation, and it can be turned off in the settings.
- Anything else leaves only through tools you connected: the `gh` and `glab` CLIs, MCP servers, and whatever commands the agent runs.

Found a vulnerability? See [SECURITY.md](SECURITY.md).

## Themes

A theme changes how Atlas looks and what it calls things: colors, fonts, shapes, motion, the icon set and the names of the areas. Atlas ships with two:

- **Atlas** (default): sober and dark, with space as a quiet touch.
- **Console de bordo** (ship console): an L-shaped frame, uppercase labels and bridge vocabulary, where the home screen is the "Ponte" (bridge) and the crew is the "Tripulação".

Your own theme is a single `tema.yaml` in `~/.config/atlas/temas/<id>/`. Themes are declarative only: values are checked against closed lists, with no CSS, scripts, images or URLs, so a theme can change how Atlas looks but not what it does. Start from the [example theme](docs/exemplos/tema-exemplo/tema.yaml), and pick themes in Configuração › Atlas › Aparência, with a live preview. The full guide is [docs/TEMAS.md](docs/TEMAS.md) (in Portuguese).

Atlas respects the system's "reduce motion" setting, and each person can also turn motion off.

## Roadmap

Planned or partly built. None of this is promised by a date. Each item links to its issue.

Atlas is one command bridge, assembled differently for each role: DevOps/SRE, developer, tech lead, architect, manager. The operations layer is the DevOps/SRE assembly. The other assemblies are meant to reach the same depth.

**Now: closing the beta**
- **Beta acceptance and the first release,** `v0.1.0`, with a CHANGELOG and release notes ([#30](https://github.com/fmirandatech/atlas-sre/issues/30), [#38](https://github.com/fmirandatech/atlas-sre/issues/38)).
- **Stronger package isolation.** Keep agents away from Atlas's own secrets in every mode, then separate packages beyond the harness's rules, for example one Unix user per package ([#26](https://github.com/fmirandatech/atlas-sre/issues/26)).
- **Mensageiro.** An agent in one package sends a request to another package. A person approves it on each side, and only the approved reply comes back ([#15](https://github.com/fmirandatech/atlas-sre/issues/15); next steps in [#33](https://github.com/fmirandatech/atlas-sre/issues/33)).
- **Website and bilingual docs** ([#35](https://github.com/fmirandatech/atlas-sre/issues/35)).

**Next**
- **Atlas from the terminal, for admins:** configuration through cards that only an admin approves ([#28](https://github.com/fmirandatech/atlas-sre/issues/28)), and a key bound to one package when you take over a session ([#27](https://github.com/fmirandatech/atlas-sre/issues/27)).
- **One AI account per package.** People who work for several companies at once run each package on that company's own account (a Claude login, an API key or a cloud provider), at the same time, with contexts that never mix ([#44](https://github.com/fmirandatech/atlas-sre/issues/44)).
- **Taking over a session from another computer,** with an `atlas assumir` command on your own machine ([#8](https://github.com/fmirandatech/atlas-sre/issues/8)).
- **Bilingual interface** (en-US and pt-BR) through the vocabulary catalog ([#29](https://github.com/fmirandatech/atlas-sre/issues/29)).
- **More panels by role.** For architects: architecture decision records, pull requests that touch architecture, and dependencies. For managers: a weekly summary across packages and AI cost.

**Later**
- **More engines.** OpenAI Codex as a second engine, with the same permission cards. An experimental in-house engine for other providers (Amazon Bedrock and OpenAI-compatible APIs) is in the code, but it does not use the native tools yet.
- **macOS and Windows,** most likely through containers. There is no container setup in the repository today.
- **One-line install** (`curl … | sh`).
- **Jira and Linear** as sources for the sprint panel.
- **Single sign-on and a second factor** at the entrance.
- **Agents that call each other,** such as the implementer asking the reviewer.
- **Declarative-only packages,** retiring the code extension format.

## Contributing

Contributions are welcome: bug reports, ideas, themes, agents for the catalog, and code. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to run the tests and what the project cares about. The short version:

```bash
npm ci
ATLAS_PACOTES= npm test
npm run ui:build
```

The documentation is in English and Brazilian Portuguese. Issues, pull requests and code comments are in English; Portuguese is welcome when the title starts with `[pt-BR]`. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Community

- **Community:** [Latente](https://latente.aivertice.ai/), to talk with other users
- **Questions and ideas:** [Discussions](https://github.com/fmirandatech/atlas-sre/discussions)
- **Bugs:** [Issues](https://github.com/fmirandatech/atlas-sre/issues)
- **Conduct:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## License

Atlas SRE is licensed under the [Apache License 2.0](LICENSE). See also the [NOTICE](NOTICE) file.

## Acknowledgements

Atlas stands on the work of others:

- [Claude Code](https://code.claude.com) and the Claude Agent SDK, the engine behind every mission;
- the [Model Context Protocol](https://modelcontextprotocol.io), for the tools agents receive;
- [mise](https://mise.jdx.dev), for the runtime and each package's environment;
- [PostgreSQL](https://www.postgresql.org), [Node.js](https://nodejs.org), [React](https://react.dev), [Vite](https://vite.dev) and [three.js](https://threejs.org);
- the Manrope, Saira Condensed and JetBrains Mono typefaces, bundled under the SIL Open Font License.

Atlas is an independent project. It is not affiliated with or endorsed by Anthropic or any other company named here.
