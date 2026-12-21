---
title: Usar o Atlas de um terminal
description: Ligar uma LLM de terminal ao Atlas pelo comando atlas, com os acessos da sua conta e cartões para tudo o que muda alguma coisa.
sidebar:
  order: 1
---

Com o comando `atlas`, uma LLM no terminal (o Claude Code, o Herdr ou outra CLI que aceite MCP por stdio) usa o Atlas com os acessos da sua conta: vê os seus pacotes e agentes, acompanha missões e pede para abrir uma missão ou mandar uma mensagem a uma. O que muda alguma coisa vira um cartão no Atlas, com o texto completo, e só uma pessoa aprova. A chave do terminal não responde cartão, não decide plano e não muda o modo de uma missão. Missão aberta pelo terminal nunca usa o modo "livre".

## Ligar um terminal

O instalador cria o comando em `~/.local/bin/atlas`. Se já houver outro programa com esse nome, o comando vira `atlas-sre`.

```sh
atlas conectar                      # nesta máquina (http://localhost:8780)
atlas conectar https://<o endereço do Atlas>
```

O comando mostra um código. Abra o endereço indicado, com o login da sua conta, digite o código e confira o nome do terminal, de onde veio o pedido e a conta com que ele vai agir. Depois disso, o comando oferece registrar o Atlas no Claude Code para todas as pastas. Em outra CLI, registre um servidor MCP por stdio chamado `atlas` com o comando que ele mostra.

## A chave do terminal

- A chave fica em `~/.config/atlas/terminal.json`, só para o seu usuário. No Atlas, fica só o hash dela.
- A chave vale até ser desconectada ou ficar 90 dias sem uso. Trocar a senha ou desativar a conta desconecta todos os terminais.
- `atlas estado` mostra a conta e o endereço; `atlas desconectar` desliga este terminal. Em Configuração › Terminais você vê e desconecta os seus.
- Cada chamada do terminal a um pacote entra na trilha daquele pacote, com a sua conta e o nome do terminal.
- O endereço precisa ser `https`, ou `http` só na própria máquina.

## Sessão assumida

Quando você assume a sessão de uma missão (no terminal, no tmux ou no Herdr), ela continua sendo a conversa daquele pacote, e o Atlas pode retomá-la depois com tudo o que ela leu. Por isso, nela, as ferramentas do `atlas` só leem o próprio pacote. Em outro pacote, ela pode abrir uma missão e recebe só o número e o link. Essa marca vai no comando de assumir (`ATLAS_SESSAO_PACOTE`): quem roda `claude --resume` à mão, sem ele, fica sem essa proteção, e uma aba do Herdr aberta antes desta versão também. Essa restrição é uma cortesia do programa `atlas`, não um limite garantido pelo Atlas: a chave vale para todos os pacotes da conta, fica num arquivo do seu usuário, e um agente com comandos liberados no terminal consegue lê-la e chamar a entrada direto. Não libere leitura de `~/.config/atlas` para os agentes.

