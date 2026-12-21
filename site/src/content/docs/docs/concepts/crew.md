---
title: Crew
description: Each package has its own crew of agents, with a name, a job title, a color, and a maximum mode that caps each one's freedom.
sidebar:
  order: 4
---

A package's **crew** (on screen: *Equipe*) is the set of agents that can take missions in it. Each agent has a name, a job title, a color and a **maximum mode**: the ceiling on the freedom any of its missions can get.

![The home screen for a developer role, with the crew at the top](@assets/central.png)

## Where the crew lives
One Markdown file per agent, in `.atlas/agentes/<id>.md` in the project folder, in the Claude Code agent format plus a job title, a color and a maximum mode. Agents already in the project's `.claude/agents` join the crew as they are.

An agent from the catalog, for example, starts like this (field names are in Portuguese: `cargo` is the job title, `cor` the color, `papeis` the roles it is suggested for, `autonomia_max` the maximum mode):

```markdown
---
name: Revisor
description: "Revisa merge requests e pull requests do projeto e dá um parecer com evidência."
cargo: Revisor de MR
cor: "#7aa2f7"
papeis: [techlead, dev, outro]
autonomia_max: leitura
---
```

## The catalog
Atlas ships eleven ready-made agents, suggested according to your role:

| Agent | What it does |
|---|---|
| Implementador (implementer) | writes the code for a task on its own branch, with tests, and delivers a merge request for review |
| Revisor (reviewer) | reviews merge requests and pull requests and gives an opinion backed by evidence |
| Testes (tests) | writes and runs tests, points out what is not covered and delivers the new tests in a merge request |
| Escriba (documenter) | keeps the project documentation in step with the code |
| Vigia (pipeline watcher) | investigates failed CI pipelines and proposes the fix |
| Auditor (security auditor) | looks for security risks in the code, the dependencies and the configuration |
| Guardião (dependency guardian) | watches dependencies: new, outdated, licenses and known vulnerabilities |
| Plantão (on-call) | does the first analysis of an alert: impact, likely cause and next step |
| Tesoureiro (cloud cost) | analyzes cloud costs and points out savings with the risk of each |
| Arquiteta (architecture reviewer) | reads architecture decisions and structural changes, and gives an opinion |
| Relator (status reporter) | writes the package's weekly summary in management language |

The files are in `catalogo/agentes/` in the repository.

## Assembling a crew
The Copilot, the agent of the Atlas package, offers to assemble a crew when it creates a package. Every change it proposes waits for your confirmation on screen.

:::caution[TODO: screenshot]
Missing: a package's **Equipe** (crew) screen, with the agents, their job titles and the maximum mode of each (test VM, made-up data).
:::
