---
title: Files and services
description: Configuration files, credentials, systemd services and the commands to read their logs.
sourceFile: docs/INSTALAR.md
sourceCommit: "6411ead"
sidebar:
  order: 2
---

## Files

| Path | What it is |
|---|---|
| `~/.config/atlas/pacotes.yaml` | the package registry: folder, database and ports of each one |
| `~/.config/atlas/entrada.env` | the entrance's configuration (origin, address) |
| `~/.config/atlas/secrets-admin.env` | the Postgres admin credential, used only by the package provisioner |
| `~/.config/atlas/secrets-<id>.env` | each package's database credential |
| `~/.config/atlas/secrets.env` | the API key, if you pasted one |
| `~/.config/atlas/temas/` | your themes ([Create a theme](/docs/guides/create-a-theme/)) |
| `~/.local/share/atlas/casa` | the Atlas package's folder, the control room |
| `~/.local/share/atlas/trabalho/` | working copies of the agents that write code |
| `<project folder>/.atlas/` | the package's settings and its crew |

Files in `~/.config/atlas/` that hold secrets have mode 600. None of them goes into a repository.

## Services

| Service | What it does |
|---|---|
| `atlas-entrada` | the single address: login, accounts and forwarding to the right package |
| `atlas-core@<id>` | a package's core: missions, permission cards, crew and trail |
| `atlas-web@<id>` | serves a package's interface and read views |
| `atlas-provisionar@<id>` | runs once per package: creates its database user and database and starts the two services above |

```bash
systemctl --user list-units 'atlas*'        # what is running
journalctl --user -u atlas-entrada -f       # the entrance's logs
journalctl --user -u atlas-core@<id> -f     # a package core's logs
```

A package's scheduled services (sensors, reports) are not started by the installer. Start them one by one, from the interface or with `systemctl --user enable --now <timer>`.

If your environment needs extra variables in a package's services (an internal certificate authority, a proxy), put them in `~/.config/atlas/ambiente-<id>.env`.

## Accounts and packages
- Accounts are created in Configuração › Contas (Settings › Accounts). The administrator sees every package; an operator account only sees the packages granted to it.
- Packages are created in Configuração › Pacotes (Settings › Packages), or by talking to the Atlas agent. Each new package gets its own database and services.

## Manual installation
`./instalar.sh` is the recommended path. If you prefer to assemble it by hand, or are developing Atlas, `deploy/DEPLOY.md` in the repository describes how the services are generated and started.
