# Releasing

*[Português](RELEASING.pt-BR.md)*

Atlas follows [Semantic Versioning](https://semver.org). The next version comes from the commit messages since the last one, so the `type(area): what changed` format matters.

| Commit | From 1.0 on | Before 1.0 |
|---|---|---|
| `fix:` | last number | last number |
| `feat:` | middle number | middle number |
| `feat!:` or `BREAKING CHANGE:` | first number | middle number |

During the beta, every release only raises the beta number: `v0.1.0-beta.1`, then `v0.1.0-beta.2`.

## A release, step by step
1. Pull requests are merged into `main` as usual.
2. [release-please](https://github.com/googleapis/release-please) keeps one pull request open, named `chore(main): release <version>`, with the version and the `CHANGELOG.md`.
3. When it is time to release, a maintainer reviews that pull request and merges it. The tag and the GitHub release are created.
4. The maintainer signs the release (below).

Nothing is released without a person merging that pull request. Do not create tags or releases by hand.

To choose the version, put `Release-As: 0.1.0` in the body of a commit. To leave the beta, do that and also remove `versioning`, `prerelease` and `prerelease-type` from `release-please-config.json`.

## Signing
The signature proves that a release came from the maintainer, even if the GitHub account is taken over. The private key never goes to GitHub or to the CI, and is best kept on a machine where no agent runs.

Once, create the key, with a passphrase, and keep a copy offline:
```bash
ssh-keygen -t ed25519 -f ~/.ssh/atlas-release -C atlas-release
```

For each release:
```bash
.github/scripts/sign-release.sh v0.1.0-beta.3 ~/.ssh/atlas-release
```

It signs a small file with the version, the commit and the hash of the content, and attaches both files to the release. The updater only installs versions signed by a key in `deploy/release-signers`, and it reads the list of the version **already installed**. So a new key first ships in a version signed by the old one.

If the command seems stuck after `Signing file`, it is waiting for the passphrase: on a desktop, the prompt may open in a window hidden behind others. To type it in the terminal instead, put `env -u SSH_AUTH_SOCK SSH_ASKPASS_REQUIRE=never` before the command.

Once a day, a workflow checks the newest release and opens an issue if it is still not signed. It only looks for the two files; it has no key and signs nothing.

If the key is lost, put the new one in `deploy/release-signers`, release, and say that this version is installed from the terminal, with `git pull` and `./instalar.sh`.

## When a version needs sudo
The updater does not use `sudo`. If a version changes something in `instalar.sh` that needs it, add the version to `package.json`, and the updater sends the person to the terminal:
```json
"atlas": { "pelo_terminal": ["0.2.0"] }
```

The database has a rule too: the previous version must work with the schema of the new one, because going back does not restore the backup. Add tables and columns; do not drop or rename the ones the previous version uses.
