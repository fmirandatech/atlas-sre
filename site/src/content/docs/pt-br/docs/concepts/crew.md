---
title: Equipe
description: Cada pacote tem a sua equipe de agentes, com nome, cargo, cor e um modo máximo que limita a liberdade de cada um.
sidebar:
  order: 4
---

A **equipe** de um pacote são os agentes que podem receber missões nele. Cada agente tem nome, cargo, cor e um **modo máximo**: o teto para a liberdade que qualquer missão dele pode receber.

![A Central de um papel de desenvolvimento, com a equipe no topo](@assets/central.png)

## Onde a equipe mora
Um arquivo Markdown por agente, em `.atlas/agentes/<id>.md` na pasta do projeto, no formato dos agentes do Claude Code mais cargo, cor e modo máximo. Os agentes que já estão no `.claude/agents` do projeto entram na equipe como estão.

Um agente do catálogo, por exemplo, começa assim:

```markdown
---
name: Revisor
description: "Revisa merge requests e pull requests do projeto e dá um parecer com evidência."
cargo: Revisor de MR
cor: "#7aa2f7"
papeis: [techlead, dev, outro]
autonomia_max: leitura
---
```

## O catálogo
O Atlas traz onze agentes prontos, sugeridos conforme o seu papel:

| Agente | O que faz |
|---|---|
| Implementador | escreve o código de uma tarefa num branch próprio, com testes, e entrega um MR para revisão |
| Revisor | revisa merge requests e pull requests e dá um parecer com evidência |
| Testes | escreve e roda testes, aponta o que falta cobrir e entrega os testes novos num MR |
| Escriba | mantém a documentação do projeto em dia com o código |
| Vigia | investiga pipelines de CI que falharam e propõe a correção |
| Auditor | procura riscos de segurança no código, nas dependências e na configuração |
| Guardião | vigia as dependências: novas, desatualizadas, licenças e vulnerabilidades conhecidas |
| Plantão | faz a primeira análise de um alerta: impacto, causa provável e próximo passo |
| Tesoureiro | analisa custos de nuvem e aponta economias com o risco de cada uma |
| Arquiteta | lê as decisões de arquitetura e as mudanças que mexem na estrutura, e dá parecer |
| Relator | escreve o resumo da semana do pacote em linguagem de gestão |

Os arquivos estão em `catalogo/agentes/` no repositório.

## Montar a equipe
O Copiloto, o agente do pacote Atlas, oferece montar uma equipe quando cria um pacote. Toda mudança que ele propõe espera a sua confirmação na tela.

:::caution[TODO: captura de tela]
Falta a tela **Equipe** de um pacote, com os agentes, os cargos e o modo máximo de cada um (VM de teste, dados inventados).
:::
