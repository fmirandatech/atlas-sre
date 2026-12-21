---
title: Install
description: Requirements, the one-command installer, and the first access at http://localhost:8780.
sidebar:
  order: 2
---

Atlas runs on your machine, as systemd services of your user:
- a **single entrance** in the browser, with login, at `http://localhost:8780`;
- one **package** per project, each with its own processes, database and credentials;
- the **AI agents**, which work in the project folder with Claude Code's tools and ask for permission on screen.

## Requirements
- Linux with systemd, and `apt`, `dnf` or `pacman`.
- `git` and `curl`.
- `sudo`, asked once: it installs and starts Postgres and keeps your user services running after you log out (`loginctl enable-linger`).
- Access to a Claude model, through one of these:
  - the Claude Code login on this machine (run `claude` once and sign in);
  - an Anthropic API key, pasted on the first-access screen;
  - Claude on Bedrock or Vertex, declared in the package folder's `.mise.toml` (`CLAUDE_CODE_USE_BEDROCK = "1"`, the AWS profile and so on).

Atlas never asks for your Claude account password, and it does not read, store or forward the Claude Code subscription token.

macOS and Windows are not supported yet.

## Install
```bash
git clone https://github.com/fmirandatech/atlas-sre.git
cd atlas-sre
./instalar.sh
```

The installer says what it does at each step:
1. checks the machine (Linux, systemd, package manager);
2. installs Node 24 for your user, through [mise](https://mise.jdx.dev). The system Node is not used: some distributions ship it without TypeScript support, and Atlas runs TypeScript directly;
3. installs and starts Postgres, if it is missing;
4. creates the database admin role, without superuser and with a generated password. You never type or see it: it lives in `~/.config/atlas/secrets-admin.env`, readable only by your user;
5. installs the dependencies and builds the interface;
6. installs the services, starts the entrance and creates the **Atlas** package, the control room where you talk to the agent that helps you set up the rest.

At the end it prints `Pronto. Abra http://localhost:8780` ("Done. Open …"). Running `./instalar.sh` again is safe: it checks what already exists and picks up where it stopped.

## First access
At `http://localhost:8780`:
1. **Create your account.** The first one is the administrator. The password needs at least 12 characters.
2. **Pick your role** (DevOps/SRE, developer, tech lead, architect, manager or other). It decides which panels your home screen starts with.
3. **Connect your agent.** Atlas looks for the Claude Code login on the machine and tests the connection. Without a login, the screen shows how to install Claude Code, or you paste an API key.
4. **Talk to the Copilot.** A built-in agent that knows Atlas welcomes you and offers to turn one of your project folders (or a repository it clones for you) into your first package, and to assemble a crew for it. Every change it proposes waits for your confirmation on screen. Prefer forms? You can create the package by typing a folder path on the same screen.

:::caution[TODO: screenshots]
Missing first-access screenshots, to be taken on a test VM with made-up data:
- the screen that creates the administrator account;
- picking a role;
- the "connect your agent" screen, with a detected login;
- the first conversation with the Copilot proposing a package.
:::

Then open the package, go to **Missões** (missions), pick an agent and ask for something. "Explain this project to me" is a good first mission.

## Next steps
- [Update](/docs/update/) an existing installation.
- [Files and services](/docs/reference/files-and-services/): configuration, services and logs.
- [Access from other devices](/docs/guides/remote-access/), with a TLS proxy in front.
- The manual installation, for those who prefer to assemble it by hand or are developing Atlas, is described in `deploy/DEPLOY.md` in the repository.
