# AI contribution policy

English | [Português](AI_POLICY.pt-BR.md)

Atlas is a tool for working with AI agents, and it is built with their help too. AI-assisted contributions are welcome. What matters is that a person stands behind every change. Reviewing is the scarce resource here, so these rules protect the maintainers' time.

## The rules

1. **Disclose AI use.** In the pull request (there is a checkbox for it), say which tool you used and roughly how much it did: a suggestion, a draft you rewrote, or most of the change. The same goes for issues and comments that were largely generated.
2. **Understand every line.** You must be able to explain what the change does, why, and how it fits the rest of Atlas, without asking the AI. If a reviewer asks and you cannot answer, the pull request may be closed.
3. **Run the checks yourself.** Run `ATLAS_PACOTES= npm test` and `npm run ui:build` on your machine and say what you tested. Do not paste an AI's claim that the tests pass.
4. **Read and trim generated text.** Issues, descriptions and comments written by an AI must be reviewed and edited by you: short, accurate and about this project.
5. **Respect the invariants.** An AI does not get an exception from the rules in [CONTRIBUTING.md](CONTRIBUTING.md). No secrets, no real environment data, no third-party brands in anything it produces.
6. **Open an issue first for anything large.** A big AI-generated pull request that nobody asked for and that has no prior issue may be closed without a detailed review. Opening an issue first avoids that.

## Why

A convincing-looking change is cheap to generate and expensive to review. The rules are not against AI. They keep the cost of a contribution from falling entirely on the person reviewing it.

## Consequences

Contributions that clearly ignore these rules may be closed. Repeated cases may lead to a ban under the [Code of Conduct](CODE_OF_CONDUCT.md). Maintainers may use AI at their discretion, under the same standards.
