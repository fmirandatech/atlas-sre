---
title: Permission card
description: What Claude Code would ask in the terminal becomes a card on screen, and the answer always comes from a person.
sidebar:
  order: 2
---

Agents use the harness's native tools (terminal, read, edit, search) under the harness's own permission rules: yours and the project folder's. What those rules do not allow, and what Claude Code would ask in the terminal, becomes a **permission card** on screen, with the full command or the diff.

The answer always comes from a person. Atlas does not create any path that answers on their behalf.

![An approval request on the home screen: the full command, the target, and the approve and deny buttons](@assets/hero.png)

## The answers
- **Allow once.** Only this request.
- **Allow always in this package.** Atlas writes the rule to the folder's `.claude/settings.local.json`, so Claude Code in your terminal follows the same rule.
- **Deny, with a reason.** The reason goes back to the agent, which can change its approach.

Each answer goes into the [trail](/docs/concepts/trail/), with the account that answered.

## Where cards show up
- In the mission itself, in the middle of the conversation.
- On the home screen (**Central**), in the "Aguardando você" (waiting for you) panel, with the number of pending requests.

## What does not become a card
- In the **free** mode nothing is asked, and the screen says so in red.
- What the permission rules already allow (yours, the folder's, or an "always" rule saved earlier) goes through without a card, but still goes into the trail.

## Requests from outside the screen
An LLM connected to Atlas through the `atlas` command can ask to open a mission or to send a message to one. That request also becomes a card with the full text, and only a person approves it. The terminal key cannot answer cards, decide plans or change a mission's mode. See [Use Atlas from a terminal](/docs/guides/terminal/).

## Atlas's infrastructure tools
Running a command over SSH and running an action from the catalog are Atlas's own tools, and they go through a stricter gate: the first access to each target in a mission asks, changes always ask, and destructive commands are denied. See the [security model](/docs/reference/security-model/#the-infrastructure-gate).
