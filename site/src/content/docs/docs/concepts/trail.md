---
title: Trail
description: The audit trail records every command, edit, read, search and permission decision, per mission and per package.
sidebar:
  order: 3
---

The **trail** (on screen: *Trilha*) is the record of everything the agents did. It is derived from the mission's events: nothing the agent does through a tool skips it.

![The trail screen, with the period and type filters and the CSV and JSON export buttons](@assets/trilha.png)

## What goes in
- every command, edit, read and search by the agent;
- every permission decision, with the account that answered;
- calls made from a terminal connected through the `atlas` command, with the account and the terminal's name;
- requests that cross packages, recorded in both packages' trails.

## Where to see it
- **In a mission:** a trail panel shows what that mission did.
- **In a package:** the trail screen gathers everything, filterable by period, type and text.

## Export
The trail screen exports **CSV** and **JSON**, to keep outside Atlas or to feed another tool.

## Where it is stored
In the package's own Postgres database. Each package has its own database, and one package's trail never mixes with another's.
