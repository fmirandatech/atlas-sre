---
title: Postgres admin
description: "The Postgres admin role without superuser: what it can do, how an older installation is demoted, and how to do it by hand."
sourceFile: docs/INSTALAR.md
sourceCommit: "46f5249"
sidebar:
  order: 4
---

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
