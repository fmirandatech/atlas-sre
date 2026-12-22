# Contributing to Atlas

English | [Português](CONTRIBUTING.pt-BR.md)

Thanks for wanting to help. Bug reports, ideas, themes, agents for the catalog, documentation and code are all welcome.

## Language

Atlas is officially bilingual, **en-US and pt-BR**.

- **Bilingual:** the interface, system messages, documentation, website, videos and public communication. This holds even if you are writing in Portuguese yourself. Documentation and website text ship in both languages. The interface and system messages are on their way there: until the interface has i18n, screen text goes in pt-BR through the vocabulary catalog.
- **English only:** commits, pull requests, issues, code reviews, code comments and technical text.
- **Portuguese is accepted** in an issue or pull request when its title starts with `[pt-BR]`. A maintainer may answer in English or help translate.
- Existing pt-BR identifiers (for example `src/entrada` and `pacotes`) stay as they are. Existing pt-BR code comments move to English when you touch that code.

## AI-assisted contributions

Welcome, with disclosure and with you understanding what you submit. Read the [AI contribution policy](AI_POLICY.md).

## Running it

You need Node 22.18 or newer (the installer uses Node 24). Node runs the TypeScript sources directly, so the backend has no build step.

```bash
npm ci
ATLAS_PACOTES= npm test     # core tests, with no environment package loaded
npm run ui:build            # builds the interface into ui/dist
```

Both must pass before a pull request. To try your change in a real installation, use a Linux machine or VM with systemd and run `./instalar.sh` from your clone. See [docs/INSTALAR.md](docs/INSTALAR.md).

Never commit `config.env`, `atlas.config.yaml`, `secrets.env` or anything else with a credential in it. They are in `.gitignore` for that reason.

## Tests

- Tests live in `test/*.test.ts` and run with Node's built-in test runner.
- Most of the logic is kept in pure functions so that it can be tested without a database, a network or a model. Put the decision in a pure function, test it, and keep the part that touches the outside world thin.
- A change in behavior comes with a test. A bug fix comes with a test that fails without the fix.
- Some tests read the documentation and the theme files. If you change a guide, run the tests.
- Every pull request runs the CI: core tests, database tests on a temporary Postgres, the interface and website builds, commit messages and a search for secrets. For contributors outside the project, a maintainer approves each run first.

## What the project cares about

These are the rules a change is reviewed against. A change that touches one of them needs to be discussed in an issue first.

1. **The interface executes nothing.** Only `atlas-core` acts.
2. **The agent works with the harness's native tools, under the harness's permissions.** What the harness would ask becomes a card on screen, and the answer always comes from a person. Atlas adds no path that answers for them.
3. **Everything an agent does through a tool goes into the trail.**
4. **Atlas's own infrastructure tools** (SSH commands and catalog actions) go through the gate: first access to each target asks for authorization, changes always ask, destructive actions are denied.
5. **Nothing listens outside `127.0.0.1`** by default.
6. **Secrets never go to git or to a log.** Atlas does not read, store or forward the subscription token of an AI command-line tool.
7. **Package isolation is not negotiable.** A mission in one package only sees that package's context.
8. **Packages and themes only restrict or describe.** A theme changes how Atlas looks, never what it does.
9. **No third-party brands.** No registered names, logos or interface designs of others, beyond naming the tools Atlas integrates with.

Also: text shown to a person explains itself, with no internal codes unexplained and always clear about what is a suggestion and what was actually done.

## Never in the repository

Data from a real environment (machine names, addresses, domains, ticket keys, names of people or organizations), secrets of any kind, and local configuration. Examples and tests use invented data and documentation addresses (`192.0.2.x`, `example`).

## Style

- TypeScript, ES modules, no transpilation for the backend.
- Keep dependencies few. A new dependency needs a reason in the pull request.
- Interface text goes through the vocabulary catalog (`ui/src/vocabulario.ts`), by key, so that themes can rename things and the text can exist in both languages. A test rejects theme terms written directly in a screen.
- Commit messages are in English and follow `type(area): what changed`, for example `fix(temas): ...` or `feat(ui): ...`.

## Proposing a change

1. For anything larger than a small fix, open an issue first and describe the problem. It saves you from building something that will not be merged.
2. Fork, create a branch, and keep the pull request focused on one thing.
3. Run the tests and the interface build before opening it.
4. Fill in the pull request template: what changed, why, and how you tested it. Screenshots help for anything visual.

### Good first issues

New here? Look for issues labeled [`good first issue`](https://github.com/fmirandatech/atlas-sre/labels/good%20first%20issue): small, well described, with a pointer to where to start. Larger tasks that welcome outside help carry `help wanted`.

1. Comment on the issue to say you are taking it, so two people do not do the same work. If nobody hears from you for a couple of weeks, it goes back to the pool.
2. Ask anything that is unclear right there in the issue.
3. Open a draft pull request early if you want feedback along the way.

### Themes and agents

- A new built-in theme or a change to the theme format: read [docs/TEMAS.md](docs/TEMAS.md) first. Themes you make for yourself need no pull request; they live in `~/.config/atlas/temas/`.
- A new agent for the catalog is a Markdown file in `catalogo/agentes/`. Look at the existing ones for the header fields.

## Getting help

- **Questions and "how do I":** GitHub Discussions, not issues.
- **Chat with other users:** the [Latente](https://latente.aivertice.ai/) community.
- **A bug or an idea:** open an issue with the matching template.
- **A vulnerability:** do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## How decisions are made

See [GOVERNANCE.md](GOVERNANCE.md) and [MAINTAINERS.md](MAINTAINERS.md).

## Conduct

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
