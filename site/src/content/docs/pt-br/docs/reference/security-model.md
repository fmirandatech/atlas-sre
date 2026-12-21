---
title: Modelo de segurança
description: "O que o Atlas faz e não faz ao entregar ferramentas reais a um agente de IA: o que escuta onde, o que nunca é guardado, o portão de infraestrutura e o que sai da máquina."
sidebar:
  order: 1
---

O Atlas entrega ferramentas de verdade a um agente de IA na sua máquina. Esta página diz o que ele faz e o que não faz a respeito. Achou uma vulnerabilidade? Veja o [SECURITY.md](https://github.com/fmirandatech/atlas-sre/blob/main/SECURITY.md).

## As regras que não mudam
1. **A interface não executa nada.** Só o `atlas-core` de cada pacote age.
2. **O agente trabalha com as ferramentas nativas do harness, sob as permissões do harness.** O que o harness perguntaria vira um cartão na tela, e a resposta é sempre de uma pessoa.
3. **Tudo o que o agente faz por uma ferramenta entra na trilha.** Nada passa por fora.
4. **As ferramentas de infraestrutura do próprio Atlas passam pelo portão** descrito abaixo.
5. **Nada escuta fora de `127.0.0.1` por padrão.**
6. **Segredos nunca no git nem em log.** O Atlas não lê, não guarda e não repassa token de assinatura de CLI de IA.
7. **Isolamento de pacote.** Uma missão do pacote X só enxerga o contexto de X: processos, banco, credenciais e pasta próprios.
8. **Pacotes e temas só restringem ou descrevem.** Um tema muda como o Atlas aparece, nunca o que ele faz.

## O que roda onde
- Tudo roda na sua máquina, com o seu usuário, como serviços do systemd do usuário. O Atlas não tem telemetria própria.
- Todo serviço escuta em `127.0.0.1` por padrão. A entrada se recusa a escutar em outro endereço sem uma origem `https` configurada; chegar ao Atlas de outros aparelhos pede um proxy com TLS na frente. Veja [Acesso de outros aparelhos](/pt-br/docs/guides/remote-access/).
- A entrada exige login. As senhas são guardadas como hash scrypt, com mínimo de 12 caracteres. Ainda não há login único (SSO) nem segundo fator.

## O que o Atlas não lê nem guarda
- Ele nunca pede a senha da sua conta do Claude, e não lê, não guarda e não repassa o token de assinatura do Claude Code. Só confere que existe um login e deixa o SDK usá-lo.
- Se você preferir colar uma chave da API, ela fica em `~/.config/atlas/secrets.env`, legível só pelo seu usuário, e nunca volta ao navegador.
- As senhas de banco geradas ficam em `~/.config/atlas/`, também legíveis só pelo seu usuário (permissão 600). Nada secreto pertence ao repositório.

## O que o agente alcança
- Os agentes usam as ferramentas nativas do harness (terminal, ler, editar, buscar) na pasta do pacote, sob as regras de permissão do próprio harness: as suas e as da pasta. O que essas regras não liberam vira um [cartão](/pt-br/docs/concepts/permission-card/) para você responder. No modo "livre" nada é perguntado, e a tela avisa em vermelho.
- O processo do agente começa com um ambiente limpo: uma lista curta de variáveis básicas mais o que a configuração do `mise` do próprio pacote declara. As variáveis internas do Atlas e tudo o que estiver nos arquivos `.env` da pasta ficam de fora.
- As missões recebem o servidor MCP do Atlas e os do `.mcp.json` do projeto. Os servidores MCP do seu Claude Code pessoal ficam de fora, a menos que você libere um para um pacote específico.
- Isolamento de pacote quer dizer processos, bancos, credenciais e pastas de trabalho separados. Um pedido pode cruzá-lo: do pacote Atlas, o assistente pode pedir para abrir uma missão em outro pacote que a sua conta enxerga. Você aprova um cartão com o pacote, o agente, o modo e o texto completo; o assistente recebe só o número e o link, e as duas trilhas registram o pedido.

:::caution[Não é um sandbox]
O agente roda com o seu usuário, e as regras de permissão são o que fica entre ele e o resto dos seus arquivos. Defina-as com isso em mente. Não libere leitura de `~/.config/atlas` para os agentes.
:::

## O portão de infraestrutura
As ferramentas de infraestrutura do próprio Atlas (rodar um comando por SSH, rodar uma ação de um catálogo) têm um portão mais rígido que o das ferramentas nativas:

| Situação | O que o Atlas faz |
|---|---|
| Primeiro acesso a cada alvo, em cada missão | pede autorização |
| Comando ou ação que muda alguma coisa | pede autorização, sempre |
| Comando destrutivo | nega |
| Alvo protegido | não aceita mudança |
| Alvo fora do inventário | conta como produção |
| Executor de ações | começa em modo sombra, em que só registra o que faria |

## O que sai da sua máquina
- Os prompts, os arquivos que o agente lê e a saída dos comandos que ele roda vão para o seu provedor de modelo, exatamente como iriam com o Claude Code no terminal. O seu `~/.claude/CLAUDE.md` pessoal, se existir, entra nas instruções do agente.
- Qualquer outra coisa só sai pelas ferramentas que você conectou: os CLIs `gh` e `glab`, os servidores MCP e os comandos que o agente rodar.

## Administrador do Postgres sem superusuário
O `atlas_admin`, usado só pelo provisionador, tem `LOGIN CREATEDB CREATEROLE NOSUPERUSER`. Ele cria o usuário e o banco de cada pacote e não tem poder sobre o resto do Postgres.

Numa instalação de antes, em que ele era superusuário, rodar `./instalar.sh` de novo faz duas coisas, nesta ordem e numa transação só:
1. dá a ele os papéis dos pacotes que já existem (o `ATLAS_DB_USER` de cada `~/.config/atlas/secrets-<id>.env`) com `ADMIN`, `INHERIT` e `SET`;
2. tira o superusuário.

Se der erro, nada muda e o instalador avisa.

Para fazer à mão, como `postgres`, troque `<papel>` por cada usuário de pacote (por exemplo `atlas_atlas` e `atlas_entrada`):

```
sudo -u postgres psql -1 -c 'GRANT "<papel>" TO atlas_admin WITH ADMIN TRUE, INHERIT TRUE, SET TRUE' -c 'ALTER ROLE atlas_admin NOSUPERUSER CREATEDB CREATEROLE'
```

No Postgres 15 ou anterior, use `GRANT "<papel>" TO atlas_admin WITH ADMIN OPTION`.

Uma exceção: `node src/provisionar.ts <id> --migrar` passa ao usuário do pacote os objetos de um banco que outro usuário criou. Para isso, o administrador precisa ser membro desse outro dono. Faça essa migração antes de rebaixar, ou rode-a como `postgres`.

