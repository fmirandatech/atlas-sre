---
title: Visão geral
description: O que é o Atlas SRE, que problema ele resolve e como as peças se encaixam.
sidebar:
  order: 1
---

O Atlas SRE (ou só Atlas) é uma interface web local em que engenheiros despacham missões para uma equipe de agentes de código e de operações, respondem aos pedidos de permissão deles e guardam uma trilha de auditoria de tudo o que foi feito. Roda na sua máquina, com o Claude Code como motor.

![A tela inicial do Atlas: a equipe no topo, as missões em andamento e um pedido de permissão esperando resposta](@assets/hero.png)

:::note[Beta]
O Atlas está em beta e roda só em Linux com systemd. A interface está em português do Brasil.
:::

## Por que o Atlas

Um agente de código no terminal é ótimo para uma tarefa num projeto. O problema começa quando são vários agentes em vários projetos: os pedidos de permissão se acumulam em terminais que você não está olhando, ninguém lembra qual agente mudou o quê, e as credenciais de um projeto ficam a um `cd` das de outro.

O Atlas não substitui o agente. Ele dá ao agente uma ponte:

- **Uma equipe no lugar de um prompt.** Cada projeto tem agentes com nome, cargo e um teto para a liberdade que podem receber. Veja [Equipe](/pt-br/docs/concepts/crew/).
- **Permissões onde você enxerga.** O que o Claude Code perguntaria no terminal vira um cartão no navegador, com o comando completo ou a diferença da edição. Veja [Cartão de permissão](/pt-br/docs/concepts/permission-card/).
- **Uma trilha de tudo.** Cada comando, edição, leitura, busca e decisão de permissão fica registrado por missão, com busca e exportação. Veja [Trilha](/pt-br/docs/concepts/trail/).
- **Isolamento entre projetos.** Cada projeto é um pacote, com processos, banco, credenciais e pasta de trabalho próprios. Veja [Pacote](/pt-br/docs/concepts/package/).

## Como as peças se encaixam

Tudo roda na sua máquina, e todo serviço escuta em `127.0.0.1`.

- **Entrada (`atlas-entrada`).** O único endereço que você abre, na porta 8780. Cuida do login e das contas, mostra a cada conta só os pacotes liberados para ela e repassa os pedidos ao pacote certo. Ela mesma não executa nada.
- **Pacote.** Uma pasta de projeto registrada no Atlas. Cada pacote tem os seus processos `atlas-core` e `atlas-web`, o seu banco e usuário do Postgres e o seu ambiente. O que o Atlas guarda na pasta fica em `.atlas/`.
- **Núcleo (`atlas-core`).** O único processo que age. Enfileira e roda as missões, transforma os pedidos de permissão do agente em cartões e registra os eventos.
- **Interface (`atlas-web`).** Serve a tela e as leituras de um pacote. A interface não executa nada.
- **Agente.** Uma missão roda o Claude Agent SDK na pasta do pacote, como o Claude Code rodaria ali no seu terminal: o mesmo `CLAUDE.md`, as mesmas skills, hooks e regras de permissão. Ele usa as ferramentas nativas (terminal, ler, editar, buscar), o servidor MCP do Atlas e os do `.mcp.json` do projeto.
- **Trilha.** Sai dos eventos da missão: nada do que o agente faz por uma ferramenta passa por fora dela.

O agente fala com o provedor do modelo pelo seu login do Claude ou pela chave da API.

## Por onde começar

1. [Instale o Atlas](/pt-br/docs/install/) e faça o primeiro acesso.
2. Leia o que é uma [missão](/pt-br/docs/concepts/mission/) e um [cartão de permissão](/pt-br/docs/concepts/permission-card/).
3. Antes de expor o Atlas a outros aparelhos, leia o [modelo de segurança](/pt-br/docs/reference/security-model/).
