---
title: Security model
description: "What Atlas does and does not do when it hands real tools to an AI agent: what listens where, what is never stored, the infrastructure gate, and what leaves the machine."
sidebar:
  order: 1
---

Atlas hands real tools to an AI agent on your machine. This page says what it does and does not do about that. Found a vulnerability? See [SECURITY.md](https://github.com/fmirandatech/atlas-sre/blob/main/SECURITY.md).

## The rules that do not change
1. **The interface executes nothing.** Only each package's `atlas-core` acts.
2. **The agent works with the harness's native tools, under the harness's permissions.** What the harness would ask becomes a card on screen, and the answer always comes from a person.
3. **Everything the agent does through a tool goes into the trail.** Nothing skips it.
4. **Atlas's own infrastructure tools go through the gate** described below.
5. **Nothing listens outside `127.0.0.1` by default.**
6. **Secrets never go to git or to a log.** Atlas does not read, store or forward the subscription token of an AI command-line tool.
7. **Package isolation.** A mission in package X only sees X's context: its own processes, database, credentials and folder.
8. **Packages and themes only restrict or describe.** A theme changes how Atlas looks, never what it does.

## What runs where
- Everything runs on your machine, as your user, as systemd user services. Atlas has no telemetry of its own.
- Every service binds to `127.0.0.1` by default. The entrance refuses to listen on another address unless it is configured with an `https` origin; reaching Atlas from other devices means putting a TLS proxy in front of it. See [Access from other devices](/docs/guides/remote-access/).
- The entrance requires login. Passwords are stored as scrypt hashes, and the minimum length is 12 characters. There is no single sign-on or second factor yet.

## What Atlas does not read or keep
- It never asks for your Claude account password, and it does not read, store or forward the Claude Code subscription token. It only checks that a login exists and lets the SDK use it.
- If you choose to paste an API key instead, it is saved in `~/.config/atlas/secrets.env`, readable only by your user, and never sent back to the browser.
- Generated database passwords live in `~/.config/atlas/`, also readable only by your user (mode 600). Nothing secret belongs in the repository.

## What the agent can reach
- Agents use the harness's native tools (terminal, read, edit, search) in the package folder, under the harness's own permission rules: yours and the folder's. What those rules do not allow becomes a [card](/docs/concepts/permission-card/) for you to answer. In the "free" mode nothing is asked, and the screen says so in red.
- The agent's process starts with a clean environment: a short list of basic variables plus what the package's own `mise` configuration declares. Atlas's internal variables and anything defined in the folder's `.env` files are left out.
- Missions receive Atlas's own MCP server and the ones in the project's `.mcp.json`. MCP servers from your personal Claude Code setup stay out unless you release one for a specific package.
- Package isolation means separate processes, databases, credentials and working folders. One request can cross it: from the Atlas package, the assistant can ask to open a mission in another package your account can see. You approve a card with the package, the agent, the mode and the full text; the assistant gets back only the mission's number and link, and both trails record it.

:::caution[Not a sandbox]
An agent runs as your user, and the permission rules are what stands between it and the rest of your files. Set them with that in mind. Do not allow agents to read `~/.config/atlas`.
:::

## The infrastructure gate
Atlas's own infrastructure tools (running a command over SSH, running an action from a catalog) have a stricter gate than the native tools:

| Situation | What Atlas does |
|---|---|
| First access to each target, in each mission | asks for authorization |
| A command or action that changes something | asks, every time |
| A destructive command | denies it |
| A protected target | accepts no change |
| A target outside the inventory | treats it as production |
| The action executor | starts in shadow mode, where it only records what it would do |

## What leaves your machine
- Prompts, the files the agent reads and the output of the commands it runs go to your model provider, exactly as they would with Claude Code in a terminal. Your personal `~/.claude/CLAUDE.md`, if you have one, is added to the agent's instructions.
- Anything else leaves only through tools you connected: the `gh` and `glab` CLIs, MCP servers, and whatever commands the agent runs.

## Postgres admin without superuser
`atlas_admin`, used only by the provisioner, has `LOGIN CREATEDB CREATEROLE NOSUPERUSER`. It creates each package's user and database and has no power over the rest of Postgres.

In an older installation, where it was a superuser, running `./instalar.sh` again does two things, in this order and in a single transaction:
1. grants it the roles of the existing packages (the `ATLAS_DB_USER` of each `~/.config/atlas/secrets-<id>.env`) with `ADMIN`, `INHERIT` and `SET`;
2. removes the superuser attribute.

If something fails, nothing changes and the installer says so.

To do it by hand, as `postgres`, replace `<role>` with each package user (for example `atlas_atlas` and `atlas_entrada`):

```
sudo -u postgres psql -1 -c 'GRANT "<role>" TO atlas_admin WITH ADMIN TRUE, INHERIT TRUE, SET TRUE' -c 'ALTER ROLE atlas_admin NOSUPERUSER CREATEDB CREATEROLE'
```

On Postgres 15 or older, use `GRANT "<role>" TO atlas_admin WITH ADMIN OPTION`.

One exception: `node src/provisionar.ts <id> --migrar` hands the package user the objects of a database created by another user. For that, the admin must be a member of that other owner. Do this migration before demoting it, or run it as `postgres`.
