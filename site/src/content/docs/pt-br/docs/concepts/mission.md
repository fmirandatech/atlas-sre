---
title: Missão
description: Uma missão é um pedido a um agente da equipe, que roda na pasta do pacote e que você acompanha ao vivo.
sidebar:
  order: 1
---

Uma **missão** é um pedido que você faz a um agente da equipe de um pacote: "me explique este projeto", "revise o PR 128", "descubra por que a API está lenta". O núcleo do pacote (`atlas-core`) enfileira a missão e roda o agente na pasta do projeto, pelo Claude Agent SDK, como o Claude Code rodaria ali no seu terminal: o mesmo `CLAUDE.md`, as mesmas skills, hooks e regras de permissão.

![Uma missão: a conversa com o agente, as ferramentas que ele usou e um cartão de permissão](@assets/missao.png)

## Abrir uma missão
Abra o pacote, vá a **Missões**, escolha um agente e escreva o pedido. Você pode anexar arquivos e citar caminhos da pasta com `@`.

## Conduzir a missão
- Acompanhe ao vivo o que o agente lê, roda e conclui.
- Mande uma mensagem no meio da missão, ou interrompa.
- Troque o modo de permissão com ela rodando.
- Responda aos [cartões de permissão](/pt-br/docs/concepts/permission-card/) que aparecem.

Um teto de custo e um limite de turnos por missão protegem contra laços.

## Modos de permissão
Cada missão roda num modo, com nomes claros:

- **pergunta antes de mudar** (o padrão);
- **aceita edições**;
- **só planeja**;
- **planeja e executa**;
- **o classificador do modelo decide**;
- **livre**: nada é perguntado, e a tela avisa em vermelho.

O modo máximo de um agente limita o que qualquer missão dele pode receber. Veja [Equipe](/pt-br/docs/concepts/crew/).

## Cópias de trabalho isoladas
Os agentes que escrevem código (o implementador e o de testes) trabalham num `git worktree`, num branch novo, fora da sua pasta. A sua pasta, o seu branch e as suas mudanças não commitadas não são tocados. O modo máximo do implementador aceita edições, mas continua perguntando antes de comandos como o push ou a abertura de um merge request, e o merge é sempre seu.

## Assumir a sessão
Você pode assumir a sessão de uma missão no terminal, no tmux ou no Herdr. Ela continua sendo a conversa daquele pacote, e o Atlas pode retomá-la depois com tudo o que ela leu. Hoje o botão "assumir" abre o terminal na tela da máquina onde o Atlas roda; veja [Usar o Atlas de um terminal](/pt-br/docs/guides/terminal/).

## O que fica registrado
Tudo o que o agente faz por uma ferramenta entra na [trilha](/pt-br/docs/concepts/trail/) da missão e do pacote.
