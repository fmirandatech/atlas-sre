# Contributing to Atlas

Thanks for wanting to help. Bug reports, ideas, themes, agents for the catalog and code are all welcome.

## Language

The code, the comments and the documentation are written in Brazilian Portuguese, and the interface too. Issues and pull requests are welcome in English or Portuguese. Text that appears on screen or in an agent's prompt is written in Portuguese.

## Running it

You need Node 22.18 or newer (the installer uses Node 24). Node runs the TypeScript sources directly, so the backend has no build step.

```bash
npm ci
ATLAS_PACOTES= npm test     # core tests, with no environment package loaded
npm run ui:build            # builds the interface into ui/dist
```

To try your change in a real installation, use a Linux machine or VM with systemd and run `./instalar.sh` from your clone. See [docs/INSTALAR.md](docs/INSTALAR.md).

Never commit `config.env`, `atlas.config.yaml`, `secrets.env` or anything else with a credential in it. They are in `.gitignore` for that reason.

## Tests

- Tests live in `test/*.test.ts` and run with Node's built-in test runner.
- Most of the logic is kept in pure functions so that it can be tested without a database, a network or a model. Follow that pattern: put the decision in a pure function, test it, and keep the part that touches the outside world thin.
- A change in behavior comes with a test. A bug fix comes with a test that fails without the fix.
- Some tests read the documentation and the theme files. If you change a guide, run the tests.

## What the project cares about

These are the rules a change is reviewed against:

1. **The interface executes nothing.** Only `atlas-core` acts, and what an agent does goes through the harness's permission rules and into the trail.
2. **Nothing listens outside `127.0.0.1`** by default.
3. **Secrets never go to git or to a log.** Atlas does not read, store or forward the subscription token of an AI command-line tool.
4. **Package isolation is not negotiable.** A mission in one package only sees that package's context.
5. **Packages and themes are declarative.** A theme changes how Atlas looks, never what it does.
6. **Descriptive text.** Everything shown to a person explains itself: no internal codes without an explanation, and always clear about what is a suggestion and what was actually done.
7. **No third-party brands.** No registered names, logos or interface designs of others, beyond naming the tools Atlas integrates with.

## Style

- TypeScript, ES modules, no transpilation for the backend.
- Keep dependencies few. A new dependency needs a reason in the pull request.
- Interface text goes through the vocabulary catalog (`ui/src/vocabulario.ts`), by key, so that themes can rename things. A test rejects theme terms written directly in a screen.
- Commit messages follow the pattern already in the history: `type(area): what changed`, for example `fix(temas): ...` or `feat(ui): ...`.

## Proposing a change

1. For anything larger than a small fix, open an issue first and describe the problem. It saves you from building something that will not be merged.
2. Fork, create a branch, and keep the pull request focused on one thing.
3. Run the tests and the interface build before opening it.
4. Fill in the pull request template: what changed, why, and how you tested it. Screenshots help for anything visual.

### Themes and agents

- A new built-in theme or a change to the theme format: read [docs/TEMAS.md](docs/TEMAS.md) first. Themes you make for yourself need no pull request; they live in `~/.config/atlas/temas/`.
- A new agent for the catalog is a Markdown file in `catalogo/agentes/`. Look at the existing ones for the header fields.

## Security issues

Do not open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md).

## Conduct

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
