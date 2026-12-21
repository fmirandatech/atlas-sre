---
title: Update
description: How to update an Atlas installation without losing accounts, missions, packages or settings.
sidebar:
  order: 3
---

In the Atlas folder:
```bash
git pull
./instalar.sh
```

The installer updates the dependencies, the interface, the services and the database of each running package, and restarts everything on the new code. Your accounts, missions, packages and settings stay as they are. If a mission is running, it stops first and tells you, so it does not cut the agent off.

## Adjusting the services
The service files in `~/.config/systemd/user/atlas-*` belong to the installer: when one changes, the previous version is kept next to it, with `.antes` ("before") in the name. To adjust a service without losing the change on the next update, use:

```bash
systemctl --user edit <service>
```

## Installing into a new folder
If you install into a new folder instead of the old one, first copy `atlas.config.yaml` and `config.env` from the old folder to the new one: this installation's choices live in them.

## Postgres admin from older installations
In an older installation, where `atlas_admin` was a superuser, running `./instalar.sh` again removes that power. The details are in the [security model](/docs/reference/security-model/#postgres-admin-without-superuser).
