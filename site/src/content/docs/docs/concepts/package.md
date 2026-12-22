---
title: Package
description: A package is a project folder registered in Atlas, with its own processes, database, credentials and folder.
sidebar:
  order: 5
---

A **package** (on screen: *pacote*) is a project folder registered in Atlas. You create one by talking to the Copilot, during the first access, or in Configuração › Pacotes (Settings › Packages), and you do not need to write code.

## What each package has
- its own `atlas-core` and `atlas-web` processes;
- its own Postgres database and user;
- its own credentials and environment;
- its own [crew](/docs/concepts/crew/) and [trail](/docs/concepts/trail/).

A mission in package X only sees X's context.

## What lives in the folder
What Atlas keeps in the folder lives under `.atlas/`:
- `.atlas/pacote.yaml`: the package's name, description and choices, such as where the project tracks work (`board`) and which MCP servers are turned off or released in missions (`mcp`);
- `.atlas/agentes/<id>.md`: the crew, one file per agent.

The rest comes from what the folder already has: `CLAUDE.md`, the agents in `.claude/agents`, `.mcp.json` and `.mise.toml` (the project's tools and environment variables).

## The agent's environment
The agent's process starts with a clean environment: a short list of basic variables plus what the package's own `mise` configuration declares. Atlas's internal variables and anything defined in the folder's `.env` files are left out.

Missions receive Atlas's own MCP server and the ones in the project's `.mcp.json`. MCP servers from your personal Claude Code setup stay out unless you release one for a specific package. Each package's integrations screen shows which servers the agents receive, with a switch to turn each one off.

## A request that crosses packages
From the Atlas package, the assistant can ask to open a mission in another package your account can see. You approve a card with the package, the agent, the mode and the full text; the assistant gets back only the mission's number and link, and both trails record it.

An agent in any package can also ask another package for something, with a person approving each step on both sides: see [Requests between packages](/docs/guides/requests-between-packages/).

## Not a sandbox
Package isolation means separate processes, databases, credentials and working folders. An agent runs as your user, and the permission rules are what stands between it and the rest of your files. Set them with that in mind.

## Accounts
The administrator sees every package; an operator account only sees the packages granted to it.

<figure class="soon"><span>Screenshot coming soon:</span> Configuração › Pacotes (settings, packages), with the services of each package.</figure>

## Extending a package with code
For operations environments (inventory, sensors, read tools and actions with safeguards) there is an older, code-based format. See [Extend a package with code](/docs/guides/extend-a-package/).
