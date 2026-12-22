---
title: Pacote
description: Um pacote é uma pasta de projeto registrada no Atlas, com processos, banco, credenciais e pasta próprios.
sidebar:
  order: 5
---

Um **pacote** é uma pasta de projeto registrada no Atlas. Você cria um pela conversa com o Copiloto, pelo primeiro acesso ou em Configuração › Pacotes, e não precisa escrever código.

## O que cada pacote tem
- os seus processos `atlas-core` e `atlas-web`;
- o seu banco e usuário do Postgres;
- as suas credenciais e o seu ambiente;
- a sua [equipe](/pt-br/docs/concepts/crew/) e a sua [trilha](/pt-br/docs/concepts/trail/).

Uma missão do pacote X só enxerga o contexto de X.

## O que fica na pasta
O que o Atlas guarda na pasta fica em `.atlas/`:
- `.atlas/pacote.yaml`: o nome, a descrição e as escolhas do pacote, como onde o projeto organiza o trabalho (`board`) e quais servidores MCP ficam desligados ou liberados nas missões (`mcp`);
- `.atlas/agentes/<id>.md`: a equipe, um arquivo por agente.

O resto vem do que a pasta já tem: o `CLAUDE.md`, os agentes de `.claude/agents`, o `.mcp.json` e o `.mise.toml` (ferramentas e variáveis de ambiente do projeto).

## O ambiente do agente
O processo do agente começa com um ambiente limpo: uma lista curta de variáveis básicas mais o que a configuração do `mise` do próprio pacote declara. As variáveis internas do Atlas e tudo o que estiver nos arquivos `.env` da pasta ficam de fora.

As missões recebem o servidor MCP do Atlas e os do `.mcp.json` do projeto. Os servidores MCP do seu Claude Code pessoal ficam de fora, a menos que você libere um para um pacote específico. A tela de integrações de cada pacote mostra quais servidores os agentes recebem, com um interruptor para desligar cada um.

## Um pedido que cruza pacotes
Do pacote Atlas, o assistente pode pedir para abrir uma missão em outro pacote que a sua conta enxerga. Você aprova um cartão com o pacote, o agente, o modo e o texto completo; o assistente recebe só o número e o link da missão, e as duas trilhas registram o pedido.

Um agente de qualquer pacote também pode pedir algo a outro pacote, com uma pessoa aprovando cada passo dos dois lados: veja [Pedidos entre pacotes](/pt-br/docs/guides/requests-between-packages/).

## Não é um sandbox
Isolamento de pacote quer dizer processos, bancos, credenciais e pastas de trabalho separados. O agente roda com o seu usuário, e as regras de permissão são o que fica entre ele e o resto dos seus arquivos. Defina-as com isso em mente.

## Contas
O administrador vê todos os pacotes; uma conta de operador vê só os pacotes liberados para ela.

![Configuração › Pacotes: o pacote Atlas e dois pacotes de exemplo, cada um com a sua pasta, o seu endereço e o seu estado](@assets/pacotes.png)

## Estender um pacote com código
Para ambientes de operações (inventário, sensores, ferramentas de leitura e ações com travas) existe um formato mais antigo, por código. Veja [Estender um pacote com código](/pt-br/docs/guides/extend-a-package/).
