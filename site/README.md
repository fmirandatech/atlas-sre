# Atlas SRE website and docs

The public site and documentation for Atlas SRE, built with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build). Static output in `dist/`, served by any static web server. No analytics, no trackers, and the content is readable without JavaScript.

## Run it

```bash
cd site
npm ci
npm run dev        # http://localhost:4321
npm run build      # writes dist/
npm run check      # sanity check of dist/ (both languages, llms.txt, .md pages)
npm run preview    # serves dist/ on 127.0.0.1
```

`SITE_URL` sets the public address used in canonical links, the sitemap, Open Graph and `llms.txt` (default: the project's domain). For a preview elsewhere: `SITE_URL=https://preview.example npm run build`.

## Where things are

- `src/pages/index.astro`, `src/pages/pt-br/index.astro`: the landing page in English (default, at `/`) and Brazilian Portuguese (`/pt-br/`). The copy for both is in `src/i18n/landing.ts`.
- `src/content/docs/docs/`: the English docs, hand-written; `src/content/docs/pt-br/docs/`: the same pages in Portuguese, with the same file names.
- `scripts/import-docs.mjs`: generates the pt-BR guides from the repository's `docs/INSTALAR.md`, `PACOTES.md` and `TEMAS.md`, which stay the source of truth. It runs before `dev` and `build`, splits each file by its `##` headings (the map is at the top of the script, and an unmapped heading stops the build), and its output is git-ignored. The pt-BR pages with no counterpart in `docs/` (overview, concepts, security model) live in `site/`.
- `src/pages/[...slug].md.ts`: the Markdown twin of every docs page, at `<page>.md`.
- `src/pages/robots.txt.ts`, `src/pages/og.png.ts`: robots.txt and the Open Graph image (cut from `docs/assets/hero.png` at build time).
- Screenshots are not copied: pages import them from the repository's `docs/assets/` folder (`@assets/...` in Markdown).

## Writing docs

- Every page has a `title` and a `description`; the description feeds the meta tag and `llms.txt`.
- Change a page in both languages in the same pull request. Portuguese is the product's language; English is the site's default.
- For a guide that comes from `docs/`, edit `docs/X.md`, not the generated page. The English translation carries `sourceFile` and `sourceCommit` in its frontmatter; after updating it, set `sourceCommit` to the last commit of `docs/X.md`. `npm run check` warns when the source moved past it.
- Facts only: if a feature is not in the code, it does not go on the site.
- A missing screenshot is a discreet `<figure class="soon">` ("screenshot coming soon"), never a visible TODO.

## Screenshots still to capture
On a test VM, with made-up data (see `docs/assets/LEIAME.md`):
- the crew screen (Equipe) of a package, with job titles and maximum modes (`concepts/crew`);
- Configuração › Pacotes with two or three made-up packages and their services (`concepts/package` and the landing's isolation pillar, which has no image until then);
- the first access: admin account, role, "connect your agent", first Copilot conversation;
- Configuração › Atlas › Aparência with a custom theme, the preview, and a refused theme.

The files in the repository's `docs/` folder (`INSTALAR.md`, `PACOTES.md`, `TEMAS.md`) are still the source the tests read. Keep them and these pages in step until one of them is retired.
