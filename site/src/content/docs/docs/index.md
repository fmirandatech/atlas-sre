---
title: Overview
description: What Atlas SRE is, the problem it solves, and how its parts fit together.
sidebar:
  order: 1
---

Atlas SRE (Atlas, for short) is a local web interface where engineers dispatch missions to a team of coding and operations agents, answer their permission requests, and keep an audit trail of everything they did. It runs on your machine, with Claude Code as the engine.

![The Atlas home screen: the crew at the top, missions in progress, and a permission request waiting for an answer](@assets/hero.png)

:::note[Beta, Portuguese interface]
Atlas is in beta and runs only on Linux with systemd. The interface is in Brazilian Portuguese today. These docs give the on-screen name of each area next to its English meaning, for example **Missões** (missions) or **Trilha** (trail).
:::

## Why Atlas

A coding agent in a terminal is great for one task in one project. The trouble starts when you have several agents across several projects: permission prompts pile up in terminals you are not looking at, nobody remembers which agent changed what, and one project's credentials sit one `cd` away from another's.

Atlas does not replace the agent. It gives it a bridge:

- **A crew instead of a prompt.** Each project has named agents with a job and a ceiling on how much freedom they can ever get. See [Crew](/docs/concepts/crew/).
- **Permissions where you can see them.** What Claude Code would ask in the terminal shows up as a card in the browser, with the full command or the diff. See [Permission card](/docs/concepts/permission-card/).
- **A trail of everything.** Every command, edit, read, search and permission decision is recorded per mission, searchable and exportable. See [Trail](/docs/concepts/trail/).
- **Isolation between projects.** Each project is a package with its own processes, database, credentials and working folder. See [Package](/docs/concepts/package/).

## How the parts fit together

Everything runs on your machine, and every service binds to `127.0.0.1`.

- **Entrance (`atlas-entrada`).** The only address you open, on port 8780. It handles login and accounts, shows each account only the packages it was granted, and forwards requests to the right package. It executes nothing itself.
- **Package.** A project folder registered in Atlas. Each package gets its own `atlas-core` and `atlas-web` processes, its own Postgres database and user, and its own environment. What Atlas keeps in the folder lives under `.atlas/`.
- **Core (`atlas-core`).** The only process that acts. It queues and runs missions, turns the agent's permission requests into cards, and records events.
- **Interface (`atlas-web`).** Serves the screens and read views of a package. The interface executes nothing.
- **Agent.** A mission runs the Claude Agent SDK in the package folder, the way Claude Code would run in your terminal there: same `CLAUDE.md`, skills, hooks and permission rules. It uses the native tools (terminal, read, edit, search), the Atlas MCP server and the servers in the project's `.mcp.json`.
- **Trail.** Derived from the mission's events: nothing the agent does through a tool skips it.

The agent talks to the model provider through your Claude login or your API key.

## Where to start

1. [Install Atlas](/docs/install/) and go through the first access.
2. Read what a [mission](/docs/concepts/mission/) and a [permission card](/docs/concepts/permission-card/) are.
3. Before exposing Atlas to other devices, read the [security model](/docs/reference/security-model/).
