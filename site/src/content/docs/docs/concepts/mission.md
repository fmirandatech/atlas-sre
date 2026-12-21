---
title: Mission
description: A mission is a request to an agent of the crew. It runs in the package folder and you follow it live.
sidebar:
  order: 1
---

A **mission** (on screen: *missão*) is a request you make to an agent in a package's crew: "explain this project to me", "review PR 128", "find out why the API is slow". The package's core (`atlas-core`) queues the mission and runs the agent in the project folder through the Claude Agent SDK, the way Claude Code would run in your terminal there: same `CLAUDE.md`, skills, hooks and permission rules.

![A mission: the conversation with the agent, the tools it used and a permission card](@assets/missao.png)

## Starting a mission
Open the package, go to **Missões** (missions), pick an agent and write the request. You can attach files and reference paths in the folder with `@`.

## Steering it
- Follow live what the agent reads, runs and concludes.
- Send a message mid-mission, or interrupt it.
- Change the permission mode while it runs.
- Answer the [permission cards](/docs/concepts/permission-card/) that show up.

A cost ceiling and a turn limit per mission guard against loops.

## Permission modes
Each mission runs in a mode with a plain name:

- **ask before changing** (the default);
- **accept edits**;
- **plan only**;
- **plan then execute**;
- **let the model's classifier decide**;
- **free**: nothing is asked, and the screen says so in red.

An agent's maximum mode caps what any of its missions can get. See [Crew](/docs/concepts/crew/).

## Isolated working copies
Agents that write code (the implementer and the tests agent) work in a `git worktree` on a new branch, outside your folder. Your checkout, your branch and your uncommitted changes are not touched. The implementer's maximum mode accepts edits but still asks before commands such as a push or opening a merge request, and merging stays with you.

## Taking over the session
You can take over a mission's session in a terminal, in tmux or in Herdr. It is still that package's conversation, and Atlas can resume it later with everything it read. Today the take-over button (*assumir*) opens the terminal on the screen of the machine where Atlas runs; see [Use Atlas from a terminal](/docs/guides/terminal/).

## What gets recorded
Everything the agent does through a tool goes into the mission's and the package's [trail](/docs/concepts/trail/).
