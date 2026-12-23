---
title: Update
description: How to update an Atlas installation without losing accounts, missions, packages or settings.
sourceFile: docs/INSTALAR.md
sourceCommit: "6411ead"
sidebar:
  order: 3
---

In the Atlas folder:
```bash
git pull
./instalar.sh
```

When a new version is out, the administrator sees a notice at the top of the screen and in the bell, with what changed. **Configuração › Atlas** (settings) shows the installed version, a button to check right away, the choice between final versions only or test versions too, and a switch to turn the check off. Atlas asks GitHub once a day which versions were published, and the request carries nothing about your installation.

## With backup and automatic return
On screen, in **Configuração › Atlas** (settings) or in the notice itself, click **instalar e reiniciar** ("install and restart"). Only the administrator sees the button, and a window shows the progress. The installed version, at the end of the menu, takes you straight there. From the terminal, in the Atlas folder:
```bash
./atualizar.sh
```

It shows what changes, asks, and installs the newest published version, without `sudo`:
1. With Atlas running, it downloads the version, checks the maintainer's signature and prepares everything in a separate folder. If something fails here, nothing has changed.
2. It backs up the databases and the configuration to `~/.local/state/atlas/backups`. That folder holds passwords and only your user can read it. Atlas never deletes backups: remove old ones when you want.
3. It switches the version, with Atlas down for a few seconds, and checks that everything came up. If it did not, or if the machine went off halfway, it goes back to the previous version by itself.

If a mission is running, it does not start. With `./atualizar.sh --quando-terminarem` ("when they finish"), it waits for the missions. The database backup is never restored by itself: use `pg_restore` for that.

It refuses to update a folder where you changed project files, or a version without a valid signature. Some versions need `sudo`; it says so, and the way is `git pull` and `./instalar.sh`. For the details: `journalctl --user -u atlas-atualizar`.

## With the installer
The installer updates the dependencies, the interface, the services and the database of each running package, and restarts everything on the new code. Your accounts, missions, packages and settings stay as they are. If a mission is running, it stops first and tells you, so it does not cut the agent off.

## Adjusting the services
The service files in `~/.config/systemd/user/atlas-*` belong to the installer: when one changes, the previous version is kept next to it, with `.antes` ("before") in the name. To adjust a service without losing the change on the next update, use:

```bash
systemctl --user edit <service>
```

## Installing into a new folder
If you install into a new folder instead of the old one, first copy `atlas.config.yaml` and `config.env` from the old folder to the new one: this installation's choices live in them.

