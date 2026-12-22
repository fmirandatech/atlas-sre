---
title: Use Atlas from a terminal
description: Connect a terminal LLM to Atlas with the atlas command, with your account's access and a card for anything that changes something.
sourceFile: docs/INSTALAR.md
sourceCommit: "46f5249"
sidebar:
  order: 1
---

With the `atlas` command, an LLM in your terminal (Claude Code, Herdr or another CLI that supports MCP over stdio) uses Atlas with your account's access: it sees your packages and agents, follows missions, and asks to open a mission or to send a message to one. Anything that changes something becomes a card in Atlas with the full text, and only a person approves it. The terminal key cannot answer cards, decide plans or change a mission's mode. A mission opened from the terminal never uses the "free" mode.

## Connecting a terminal

The installer creates the command at `~/.local/bin/atlas`. If another program already has that name, the command becomes `atlas-sre`.

```sh
atlas conectar                      # on this machine (http://localhost:8780)
atlas conectar https://<the Atlas address>
```

The command shows a code. Open the address it gives, signed in to your account, type the code, and check the terminal's name, where the request came from and the account it will act as. After that, the command offers to register Atlas in Claude Code for every folder. In another CLI, register an MCP server over stdio named `atlas` with the command it shows.

## The terminal key

- The key lives in `~/.config/atlas/terminal.json`, readable only by your user. Atlas keeps only its hash.
- The key is valid until it is disconnected or goes 90 days unused. Changing the password or deactivating the account disconnects every terminal.
- `atlas estado` shows the account and the address; `atlas desconectar` disconnects this terminal. In Configuração › Terminais (Settings › Terminals) you see and disconnect yours.
- Every call from the terminal to a package goes into that package's trail, with your account and the terminal's name.
- The address must be `https`, or `http` only on the machine itself.

## Taken-over session

When you take over a mission's session (in a terminal, in tmux or in Herdr), it is still that package's conversation, and Atlas can resume it later with everything it read. That is why, inside it, the `atlas` tools only read their own package. In another package, it can open a mission and gets back only the number and the link. This mark travels in the take-over command (`ATLAS_SESSAO_PACOTE`): someone who runs `claude --resume` by hand, without it, does not get this protection, and neither does a Herdr tab opened before this version. This restriction is a courtesy of the `atlas` program, not a limit enforced by Atlas: the key is valid for every package of the account, lives in a file of your user, and an agent with terminal commands allowed can read it and call the entrance directly. Do not allow agents to read `~/.config/atlas`.
