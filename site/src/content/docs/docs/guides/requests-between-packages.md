---
title: Requests between packages
description: One package asks another through the Mensageiro, with a person approving each step and the path opened by the admin on both sides.
sourceFile: docs/PACOTES.md
sourceCommit: "baeb06c"
sidebar:
  order: 5
---

An agent in one package can ask another package for something, for example a new database from the infrastructure package, even when different people own the two. Each step goes through a person:

1. In the package that asks, a card shows the whole request before it leaves.
2. In the package that receives it, a card shows where it came from, suggests the agent by job title and description (the person can change it) and the mode. Once approved, the mission opens there, with that package's access, and the agent receives the text as a request to weigh, not as an order.
3. When the mission ends, a card shows the reply, written for whoever asked: what was done, what they need to do, how to check it, and the limits. The person can edit it before sending. A reply that looks like it carries a password, token or key is refused: the reply says where the credential is, and the administrator hands it over by hand.
4. In the package that asked, the reply reaches the mission as instructions to weigh. If the mission has already ended, a card decides whether it continues. That package's own permission cards still apply.

When a request or a reply is denied, the reason goes back to the package that asked, and the card says so before you decide. Cards in the receiving package expire after 7 days. A mission opened by the Mensageiro does not send another request on its own; to continue the conversation, the package that asked sends a new request linked to the previous one, again through its card.

The administrator opens the path between two packages on both sides, in the package registry (`~/.config/atlas/pacotes.yaml`), outside any project folder:

```yaml
pacotes:
  - id: loja
    # ...
    mensageiro: { manda_para: [infra] }
  - id: infra
    # ...
    mensageiro: { recebe_de: [loja] }
```

Without both declarations, the request does not leave. The package that asks only learns what the other side decided, the reason and the approved reply; never the mission number there, the agent chosen or what the mission did.
