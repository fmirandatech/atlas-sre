---
title: Trilha
description: A trilha de auditoria registra cada comando, edição, leitura, busca e decisão de permissão, por missão e por pacote.
sidebar:
  order: 3
---

A **trilha** é o registro de tudo o que os agentes fizeram. Ela sai dos eventos da missão: nada do que o agente faz por uma ferramenta passa por fora dela.

![A tela Trilha, com os filtros de período e tipo e os botões de exportar CSV e JSON](@assets/trilha.png)

## O que entra
- cada comando, edição, leitura e busca do agente;
- cada decisão de permissão, com a conta que respondeu;
- as chamadas feitas por um terminal ligado pelo comando `atlas`, com a conta e o nome do terminal;
- os pedidos que cruzam pacotes, registrados nas trilhas dos dois pacotes.

## Onde ver
- **Na missão:** um painel de trilha mostra o que aquela missão fez.
- **No pacote:** a tela Trilha junta tudo, com filtro por período, tipo e texto.

## Exportar
A tela Trilha exporta em **CSV** e em **JSON**, para guardar fora do Atlas ou levar a outra ferramenta.

## Onde fica guardada
No banco Postgres do próprio pacote. Cada pacote tem o seu banco, e uma trilha não se mistura com a de outro pacote.
