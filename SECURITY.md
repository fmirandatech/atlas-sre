# Security policy

Atlas gives AI agents real tools on the machine where it runs, so security reports matter here and are taken seriously.

## Reporting a vulnerability

**Please do not open a public issue.** Report it privately through one of these:

- GitHub's private vulnerability reporting, in the **Security** tab of this repository ("Report a vulnerability");
- e-mail: felipe@mirandatech.dev.br

Include what you can of:

- what the problem is and what an attacker could do with it;
- the steps to reproduce it, or a proof of concept;
- the commit or version you tested, and your operating system;
- whether Atlas was reachable only on `127.0.0.1` or behind a proxy.

You will get an acknowledgement, and we will keep you informed while the fix is worked on. Please give us a reasonable time to release a fix before making the details public. We are glad to credit you in the release notes, if you want.

## Supported versions

Atlas is in beta. Fixes go to the main branch; there are no maintained older versions yet.

## What is in scope

- Bypassing the login, the account permissions or the separation between packages.
- Getting a service to accept requests from another origin or from outside the machine against its configuration.
- Leaking a credential, a token or a password to a log, to the browser, to the trail or to an agent's environment.
- An agent action that does not appear in the trail, or a permission request that is answered without the person's decision.
- A theme, a package file or a repository's content making Atlas run code or write outside its own folders.

## What is expected behavior

- An agent in the "free" mode runs commands without asking. That is what the mode is, and the screen warns about it.
- An agent runs as your user. Package isolation separates processes, databases, credentials and working folders; it is not a sandbox.
- Whatever the agent reads is sent to your model provider, as with any coding agent.

If you are not sure whether something is in scope, report it anyway.
