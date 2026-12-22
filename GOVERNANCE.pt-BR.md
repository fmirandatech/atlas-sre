# Governança

[English](GOVERNANCE.md) | Português

O Atlas é um projeto jovem, com um único mantenedor. Este documento diz como as decisões são tomadas hoje e como isso deve mudar.

## Modelo de hoje: ditador benevolente

O projeto segue um modelo estilo BDFL. O mantenedor listado em [MAINTAINERS.md](MAINTAINERS.md) tem a palavra final sobre rumo, escopo, versões e o que entra. Na prática:

- A maior parte das decisões acontece às claras, em issues, pull requests e Discussions. Qualquer pessoa pode propor e debater.
- O mantenedor busca consenso e explica o motivo quando uma proposta é recusada.
- Qualquer coisa que toque os invariantes do projeto (veja [CONTRIBUTING.pt-BR.md](CONTRIBUTING.pt-BR.md)) é discutida numa issue antes de existir código. Os invariantes só mudam por uma decisão explícita e escrita.
- Relatos de segurança são tratados em privado, como descreve o [SECURITY.md](SECURITY.md).

## Papéis

- **Contribuidor:** quem abre uma issue, envia um pull request, melhora a documentação ou ajuda outras pessoas.
- **Mantenedor:** tem direito de aceitar mudanças e participa das decisões. Listado em [MAINTAINERS.md](MAINTAINERS.md).

## Como o projeto deve evoluir

1. Quem envia vários bons pull requests e ajuda em revisões e triagem pode ser convidado a ser mantenedor, talvez com um escopo menor no começo (documentação, temas, uma área do código).
2. Com dois ou mais mantenedores, mudanças do dia a dia precisam da aprovação de um mantenedor, e mudança nos invariantes, na licença ou neste documento precisa do acordo de todos. O mantenedor original mantém o voto de desempate até o projeto superar este modelo.
3. Se o projeto crescer o bastante, os mantenedores escreverão uma carta de princípios com um grupo diretor e um processo para incluir e remover mantenedores. Mudanças na governança são feitas por pull request neste arquivo e anunciadas em Discussions.

## Inatividade e sucessão

Um mantenedor ausente por muito tempo pode passar a emérito por acordo dos demais. Enquanto houver um só mantenedor, a continuidade do projeto depende dessa pessoa; se o projeto for abandonado, a licença ([LICENSE](LICENSE)) permite que qualquer um faça um fork.

## Conduta

Todos, mantenedores inclusive, seguem o [Código de Conduta](CODE_OF_CONDUCT.md).
