# Governance

Atlas is a young project with a single maintainer. This document says how decisions are made today and how that is expected to change. It is available in English only for now; a pt-BR version will follow.

## Model today: benevolent dictator

The project follows a BDFL-style model. The maintainer listed in [MAINTAINERS.md](MAINTAINERS.md) has the final say on direction, scope, releases and what gets merged. In practice:

- Most decisions happen in the open, in issues, pull requests and Discussions. Anyone can propose and argue.
- The maintainer aims for consensus, and explains the reason when a proposal is declined.
- Anything touching the project's invariants (see [CONTRIBUTING.md](CONTRIBUTING.md)) is discussed in an issue before any code is written. These invariants change only by an explicit, written decision.
- Security reports are handled privately, as described in [SECURITY.md](SECURITY.md).

## Roles

- **Contributor:** anyone who opens an issue, sends a pull request, improves the docs or helps others.
- **Maintainer:** has merge rights and takes part in decisions. Listed in [MAINTAINERS.md](MAINTAINERS.md).

## How the project is expected to evolve

1. A contributor who sends several good pull requests and helps with reviews and triage can be invited to become a maintainer, possibly with a narrower scope first (documentation, themes, a single area of the code).
2. With two or more maintainers, day-to-day changes need one maintainer's approval, and a change to the invariants, the license or this document needs agreement from all maintainers. The original maintainer keeps the tie-breaking vote until the project outgrows this model.
3. If the project grows enough, the maintainers will write a charter with a steering group and a process for adding and removing maintainers. Changes to governance are made by pull request to this file, announced in Discussions.

## Inactivity and succession

A maintainer who is away for a long time may be moved to emeritus status by agreement of the other maintainers. While there is only one maintainer, the project's continuity depends on that person; if the project is ever abandoned, the license ([LICENSE](LICENSE)) lets anyone fork it.

## Conduct

Everyone, maintainers included, follows the [Code of Conduct](CODE_OF_CONDUCT.md).
