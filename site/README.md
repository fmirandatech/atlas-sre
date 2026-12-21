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
- `src/content/docs/docs/`: the English docs; `src/content/docs/pt-br/docs/`: the same pages in Portuguese, with the same file names.
- `src/pages/[...slug].md.ts`: the Markdown twin of every docs page, at `<page>.md`.
- `src/pages/robots.txt.ts`, `src/pages/og.png.ts`: robots.txt and the Open Graph image (cut from `docs/assets/hero.png` at build time).
- Screenshots are not copied: pages import them from the repository's `docs/assets/` folder (`@assets/...` in Markdown).

## Writing docs

- Every page has a `title` and a `description`; the description feeds the meta tag and `llms.txt`.
- Change a page in both languages in the same pull request. Portuguese is the product's language; English is the site's default.
- Facts only: if a feature is not in the code, it does not go on the site.
- A missing screenshot is a `:::caution[TODO: ...]` block saying which screen to capture, with made-up data on a test VM.

The files in the repository's `docs/` folder (`INSTALAR.md`, `PACOTES.md`, `TEMAS.md`) are still the source the tests read. Keep them and these pages in step until one of them is retired.
