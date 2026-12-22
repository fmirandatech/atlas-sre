---
title: The tema.yaml file
description: Reference for every field of tema.yaml, the accepted values, the limits, and how the installation's default theme is chosen.
sourceFile: docs/TEMAS.md
sourceCommit: "2da4073"
sidebar:
  order: 3
---

A theme is a folder in `~/.config/atlas/temas/<id>/` with a `tema.yaml` file. For the step by step, see [Create a theme](/docs/guides/create-a-theme/). Field names are in Portuguese, as Atlas reads them.

## Fields

| Field | Required | What it is |
|---|---|---|
| `id` | yes | same as the folder name |
| `nome` | yes | the name in the picker (up to 40 characters) |
| `descricao` | no | one sentence about the theme (up to 200) |
| `autor` | no | who made it (up to 60) |
| `formato` | yes | always `1` |
| `base` | no | the built-in theme that supplies what you do not declare (`padrao` or `console`); without `base`, it inherits from `padrao` |
| `cores` | no | colors, below |
| `fontes` | no | `rotulo` and `dado`, below |
| `formas` | no | frame, radius, transition, clock and label case |
| `movimento` | no | background, intensity and panel entrance |
| `som` | no | `de-inicio` |
| `icones` | no | the icon set |
| `vocabulario` | no | the on-screen phrases the theme replaces |

Text values (`nome`, `descricao`, `autor` and the vocabulary phrases) are plain text: no line breaks, no `<` or `>`, no control characters, no invisible characters (zero-width ones and the BOM) and no marks that reverse text direction.

Any key not on this page refuses the theme (Atlas says which).

### Colors (`cores`)
Every color is written in hexadecimal, in quotes: `"#rgb"`, `"#rrggbb"` or `"#rrggbbaa"`. No color names, `rgb()`, `url()` or any other CSS value.

| Key | Where it shows |
|---|---|
| `fundo` | the screen background |
| `painel` | the panel background |
| `painel-2` | the background inside panels (rows, blocks) |
| `linha` | borders and dividers |
| `texto` | the main text |
| `texto-fraco` | secondary text |
| `acento` | the highlight color (buttons, selected tab, titles) |
| `missao` | missions and crew |
| `saude` | infrastructure health |
| `alerta` | alerts and errors |
| `comunicacao` | communications, log and trail |
| `ok` | all good |
| `aguardo` | waiting for someone |
| `producao` | production marker |
| `nao-producao` | non-production marker |
| `sobre-cor` | text on a colored background (a button in the accent color) |
| `campo` | form field background |
| `sombra` | shadows and veils |
| `brilho` | glows and light highlights |
| `informacao` | information notices |
| `agente-1` to `agente-8` | badge colors for agents without a color of their own |

Atlas checks the contrast of `texto` against `fundo` and `painel`. Below 4.5:1 (the AA level) the theme is accepted, but the picker shows a warning.

### Fonts (`fontes`)
`rotulo` is the font for labels and running text; `dado` is the one for numbers, times and technical names. Accepted values:

| Value | Font |
|---|---|
| `manrope` | Manrope (bundled with Atlas) |
| `saira-condensed` | Saira Condensed (bundled with Atlas) |
| `jetbrains-mono` | JetBrains Mono (bundled with Atlas) |
| `sistema` | the system sans-serif font |
| `sistema-mono` | the system monospace font |

### Shapes (`formas`)

| Key | Values |
|---|---|
| `moldura` | `reta` (straight) or `cotovelo` (the console's L-shaped frame) |
| `raio` | corner rounding, from 0 to 24 (pixels) |
| `transicao` | `nenhuma` (none), `suave` (smooth) or `varredura` (sweep), between areas |
| `relogio` | `comum` (calendar date) or `bordo` (year and day of year, like a ship's log) |
| `caixa-rotulos` | `normal` or `alta` (uppercase labels) |

### Motion and sound

| Key | Values |
|---|---|
| `movimento.fundo` | `nenhum` (none), `estrelas` (stars) or `nebulosa` (nebula) |
| `movimento.intensidade` | from 0 to 1 |
| `movimento.entrada-paineis` | `true` or `false` (panels enter in sequence) |
| `som.de-inicio` | `ligado` (on) or `desligado` (off); each person can still toggle it on screen |
| `icones` | `linha` (line) or `console` |

With "reduce motion" on in the system, nothing animates, whatever the theme. Each person can also turn motion off with the switch in the Appearance section; that choice is kept in the browser and wins over the theme.

### Vocabulary (`vocabulario`)
Replaces on-screen phrases by key. Each key has lowercase parts separated by dots (for example, `estacao.ponte`), and the value is the whole phrase. If the original phrase has a variable in braces, such as `{n}`, keep it in yours. The list of keys and the source phrases are in `ui/src/vocabulario.ts`. A key Atlas does not know does not refuse the theme, but shows up as a warning, because it changes nothing on screen.

```yaml
vocabulario:
  estacao.ponte: Painel
  estacao.frota: Servidores
  casca.subtitulo: copiloto de operações
```

## Limits
- `tema.yaml` can be up to 64 KiB.
- Atlas reads up to 40 themes from the folder; any beyond that show up as refused.
- The vocabulary accepts up to 400 keys, with up to 160 characters per phrase.
- Atlas does not follow symbolic links: neither the theme folder nor `tema.yaml` can be one.
- The YAML cannot use anchors and aliases (`&` and `*`), nor repeat a key.

## The installation's default theme
Whoever has not picked a theme sees the installation's default. It is set by the `tema:` key in `atlas.config.yaml`:

```yaml
tema: padrao
```

Which file counts, by the same rule as the terminal choice:
- if the installation uses `ATLAS_CONFIG` (the `atlas.config.yaml` outside the repository) and it has `tema:`, that one counts;
- otherwise, the general `atlas.config.yaml`, at the root of the Atlas folder;
- for packages behind the entrance, each of which has its own file, only the general one counts: the default theme does not change from one package to another.

Any accepted theme works, built-in or yours. A value that is not an id, does not exist, or belongs to a refused theme falls back to the initial theme (`padrao`), with a warning in the log (once). The entrance's login and welcome pages also use the colors, font and phrases of the installation default. Changing the file applies the next time the page opens, without a restart.

The order that decides the theme is: the account's choice (behind the entrance), then the installation default, then the initial theme. Without the entrance, this browser's choice takes the place of the account's.
