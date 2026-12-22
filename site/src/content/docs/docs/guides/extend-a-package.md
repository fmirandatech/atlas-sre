---
title: Extend a package with code
description: "The older, code-based extension format for operations environments: inventory, sensors, read tools and actions with safeguards."
sourceFile: docs/PACOTES.md
sourceCommit: "baeb06c"
sidebar:
  order: 4
---

:::note[Older format]
This format predates the [folder-based package](/docs/concepts/package/), which needs no code. The plan is to replace it with declarations in `.atlas/pacote.yaml`.
:::

This page describes how to extend Atlas with code, for operations environments: inventory, sensors, read tools and actions with safeguards.

An extension is a `packs/<id>/` folder with a `pacote.ts` that default-exports a `PacoteAtlas`. The interface is in `src/core/pacote.ts`.

Start by copying `packs/exemplo/`. It is the smallest useful package: it watches the machine itself.

```bash
cp -r packs/exemplo packs/my-environment
# change id: "exemplo" to "my-environment" in pacote.ts, and list it in atlas.config.yaml
```

## Extension points (all optional)
| Field | What for | In the example |
|---|---|---|
| `ferramentas()` | **read** tools the agents use (the Claude Agent SDK `tool()` format) | `disco_local`, `carga_local` |
| `papeis` | folders with `.md` files in the `.claude/agents` format: frontmatter `name`, `description`, `tools`, `model` and the prompt | `papeis/observador.md` |
| `times` | a leader with subagents | `time-exemplo` |
| `doutrina` | environment rules added to the prompt of the general agent and of the teams | 2 lines |
| `estacoes` | continuous services shown in the Infrastructure area; with `script` and `agenda`, the installer generates the units | `sensor.ts` every 15 min |
| `migracoes` | the package's SQL, applied after the core schema | — |
| `classificarComando` | classifier for the infrastructure tools' gate, for commands on hosts | — (uses the conservative default) |
| `acoes` | action catalog folders (YAML with safeguards) | — |
| `mcpJson` | `.mcp.json` with MCP servers that roles name in `tools` | — |
| `rotasWeb`, `recursos`, `paginas` | what the extension adds to the interface: atlas-web `GET`/`POST` routes and resources (`casos`, `frentes`, `briefing`) that turn interface areas on | — |
| `datasourceDoCluster` | explains "no telemetry" in cluster health | — |

## Cluster names (`nomes:` in `.atlas/pacote.yaml`)
The map groups clusters by technology and shows a short name. Alerts and cases match the inventory's cluster with Grafana's. For that, Atlas reads the technology and the environment from the cluster's name.

On its own, the core only recognizes:
- **common technologies:** the prefixes `k8s-`, `kubernetes-`, `eks-`, `aks-`, `gke-` and `swarm-`, and the names `rabbitmq`, `redis`, `kafka`, `postgres`, `mysql` and `mongodb`;
- **common environment suffixes:** `prod`, `production`, `staging`, `stg` and `dev`.

A name that matches nothing goes into the "Outros serviços" (other services) group and shows in full.

If the environment uses another convention, the package declares it in this block. It only adds to the neutral rules, never removes:

```yaml
nomes:
  tecnologias:                  # cluster name prefix that indicates the technology
    k8s: ["kc-"]                # accepted ids: k8s, swarm, dados
    dados: ["fila"]
  ambientes:                    # end of the name (after - or _) that indicates the environment
    prod: ["prd"]               # accepted ids: prod, staging, dev
    staging: ["hmg"]
  ocultar-prefixos: ["kc-"]     # dropped from the short name on the map
  comparar-sem-prefixos: ["coletor-"]   # ignored when matching the inventory name with Grafana's
```

With this block:
- `kc-loja-prd` goes into Kubernetes, production environment, and shows as "loja";
- the inventory's `kc-loja-prod` cluster matches Grafana's `coletor-loja-prd`.

Each value is a short lowercase text (letters, digits, `_`, `.` and `-`, up to 40 characters), at most 20 per list. Values outside that are ignored. The block reaches the interface through `/sobre`.

## Rules
- **Host actions only through the core.**
  - The extension offers reads. Whatever changes a host goes through `ssh_comando` or `acao_catalogo`, Atlas's infrastructure tools, which have their own gate: the first access to each target in a mission asks, changes always ask, and destructive commands are denied.
  - Do not publish a tool that performs an action on its own.
- **Keep `pacote.ts` light.**
  - Never open a database or the network on import: the core imports the manifest even during migration.
  - Load tools and routes with `await import(...)` inside the functions.
- **Guard station scripts.**
  - Run `main()` only when called directly: `if (import.meta.filename === process.argv[1])`.
  - Importing a module must never run the collection.
- **Inventory.**
  - The sensor writes to `atlas.hosts`, with class `prod` or `nao-prod` and the `protegido` (protected) field.
  - An unknown host counts as production.
  - Findings go to `atlas.findings` with a stable `fingerprint`. See `packs/exemplo/sensor.ts`.
- **Import the core through `#atlas/...`**, for example `import { q } from "#atlas/db/client.ts"`.
- **Descriptive text.** What shows on screen and in prompts is for people: no internal codes without an explanation.

## Tests
Put tests in `packs/<id>/test/*.test.ts`. `npm test` runs the core's tests and every package's.
