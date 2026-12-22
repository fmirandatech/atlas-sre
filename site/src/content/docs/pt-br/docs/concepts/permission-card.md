---
title: Cartão de permissão
description: O que o Claude Code perguntaria no terminal vira um cartão na tela, e quem responde é sempre uma pessoa.
sidebar:
  order: 2
---

Os agentes usam as ferramentas nativas do harness (terminal, ler, editar, buscar) sob as regras de permissão do próprio harness: as suas e as da pasta do projeto. O que essas regras não liberam, e que o Claude Code perguntaria no terminal, vira um **cartão de permissão** na tela, com o comando completo ou a diferença da edição.

A resposta é sempre de uma pessoa. O Atlas não cria nenhum caminho que responda por ela.

![Um pedido de aprovação na Central: o comando completo, o alvo e os botões de aprovar e negar](@assets/hero.png)

## As respostas
- **Permitir uma vez.** Vale só para esse pedido.
- **Permitir sempre neste pacote.** O Atlas grava a regra no `.claude/settings.local.json` da pasta, e o Claude Code no seu terminal passa a seguir a mesma regra.
- **Negar, com um motivo.** O motivo volta ao agente, que pode mudar de abordagem.

Cada resposta entra na [trilha](/pt-br/docs/concepts/trail/), com a conta que respondeu.

## Onde os cartões aparecem
- Na própria missão, no meio da conversa.
- Na Central, no painel "Aguardando você", com o número de pedidos pendentes.

## O que não vira cartão
- No modo **livre**, nada é perguntado, e a tela avisa em vermelho.
- O que as regras de permissão já liberam (as suas, as da pasta, ou uma regra "sempre" gravada antes) passa sem cartão, mas entra na trilha.

## Pedidos que vêm de fora da tela
Uma LLM ligada ao Atlas pelo comando `atlas` pode pedir para abrir uma missão ou mandar uma mensagem a uma. Esse pedido também vira um cartão, com o texto completo, e só uma pessoa aprova. A chave do terminal não responde cartão, não decide plano e não muda o modo de uma missão. Veja [Usar o Atlas de um terminal](/pt-br/docs/guides/terminal/).

## As ferramentas de infraestrutura do Atlas
O comando por SSH e as ações do catálogo, que são ferramentas do próprio Atlas, passam por um portão mais rígido: o primeiro acesso a cada alvo numa missão pede autorização, mudança pede sempre e comando destrutivo é negado. Veja o [modelo de segurança](/pt-br/docs/reference/security-model/#o-portão-de-infraestrutura).
