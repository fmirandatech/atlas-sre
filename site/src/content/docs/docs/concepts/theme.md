---
title: Theme
description: A theme changes how Atlas looks and what it calls things on screen, never what it does.
sidebar:
  order: 6
---

A **theme** changes how Atlas looks and what it calls things: colors, fonts, shapes, motion, the start-up sound, the icon set and the names of the areas (for example, "Central" or "Ponte").

![The same screen side by side in the Atlas theme and in the ship console theme](@assets/temas.png)

## The built-in themes
- **Atlas** (`padrao`): sober and dark, with space as a quiet touch.
- **Console de bordo** (`console`, the ship console): an L-shaped frame, uppercase labels and bridge vocabulary, where the home screen is the "Ponte" (bridge) and the crew is the "Tripulação".

## Declarative only
Your own theme is a single `tema.yaml` in `~/.config/atlas/temas/<id>/`. Values are checked against closed lists, with no CSS, scripts, images or URLs. A theme changes how Atlas looks, not what it does. A theme with any problem is refused as a whole, and the others stay available.

## Picking a theme
In Configuração › Atlas › Aparência (Settings › Atlas › Appearance), with a live preview. Behind the entrance, the choice is saved in your account and applies to every package.

![The Appearance section previewing the ship console theme, before saving](@assets/aparencia.png)

## Motion
Atlas respects the system's "reduce motion" setting, and each person can also turn motion off in the Appearance section.

## Going further
- [Create a theme](/docs/guides/create-a-theme/): from the example to a saved theme.
- [The tema.yaml file](/docs/reference/theme-file/): every field and every limit.
