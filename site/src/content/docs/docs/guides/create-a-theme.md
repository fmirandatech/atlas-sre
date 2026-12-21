---
title: Create a theme
description: From the example theme to your own saved theme, with a live preview, inheritance from a built-in theme, and what to do when a theme is refused.
sidebar:
  order: 3
---

A theme is **declarative only**: a `tema.yaml` file with values checked against closed lists. It carries no CSS, scripts, images or URLs, and it does not change what Atlas does: only how it looks. Every field is described in [The tema.yaml file](/docs/reference/theme-file/).

## Where your theme lives
Each theme is a folder inside `~/.config/atlas/temas/`, with a `tema.yaml` file:

```
~/.config/atlas/temas/
  aurora/
    tema.yaml
```

- The folder name is the theme's `id`, and the `id` inside the file must be **the same** as the folder name.
- The `id` uses only lowercase letters, digits and hyphens (up to 40 characters), and cannot be a built-in theme's (`padrao`, `console`).
- To test from another folder, point `ATLAS_TEMAS_DIR` at it before starting atlas-web.

The quickest start is to copy the [full example](https://github.com/fmirandatech/atlas-sre/blob/main/docs/exemplos/tema-exemplo/tema.yaml), from inside the Atlas folder:

```
mkdir -p ~/.config/atlas/temas
cp -r docs/exemplos/tema-exemplo ~/.config/atlas/temas/aurora
```

Then replace `id: tema-exemplo` with `id: aurora` in `tema.yaml`.

## Inheritance
You do not need to declare everything. With `base: console`, for example, the theme starts identical to the ship console and only changes what you write:

```yaml
id: console-verde
nome: Console verde
formato: 1
base: console
cores:
  acento: "#4fd1a5"
```

Without `base`, whatever is missing comes from `padrao`. The vocabulary also inherits: the base's phrases still apply, and yours override them.

## How to test
1. Save `tema.yaml` in the theme's folder.
2. Open Configuração (settings), the Atlas tab, Aparência (appearance) section, or reload the page if it was already open.
3. Your theme shows up with the "seu" (yours) badge. Click its card: the whole screen changes at once, as a preview.
4. Like it? Click **salvar** (save). Behind the entrance, the theme is saved in your account and applies to every package. With direct access through the port, it is kept only in this browser.
5. To go back to the previous theme without saving, use **desfazer a prévia** (undo preview); leaving the tab also undoes it. The preview only lives on screen: if you close the page without saving, it is not kept.
6. Edited the `tema.yaml` of the theme in use? Reload the page: the screen picks up the new version of the file.

To check from the terminal, the list the screen uses comes from atlas-web's `GET /api/temas`, with each theme accepted or refused and the reason.

## Refused theme
A theme with any problem is **refused as a whole**: it is not applied and cannot be picked. In the Appearance section it appears in the list "Temas que não puderam ser usados" (themes that could not be used), with the place and the reason. The messages are in Portuguese, for example:

- `Em cores.acento: cor só em #rgb, #rrggbb ou #rrggbbaa.` (colors.accent: only `#rgb`, `#rrggbb` or `#rrggbbaa`)
- `Em id: precisa ser igual ao nome da pasta (aurora).` (id must match the folder name)
- `Em css: chave desconhecida.` (unknown key)
- `O arquivo: grande demais (limite de 64 KiB).` (file too large)

Fix `tema.yaml` and reload the page. A bad theme never breaks the screen or the list: the other themes stay available.

:::caution[TODO: screenshot]
Missing: the **Configuração › Atlas › Aparência** section, with a custom theme marked "seu", the preview on, and the "Temas que não puderam ser usados" list showing an example reason (test VM, made-up data).
:::
