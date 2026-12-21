---
title: Instalar
description: Requisitos, o instalador de um comando e o primeiro acesso em http://localhost:8780.
sidebar:
  order: 2
---

O Atlas roda na sua máquina, como serviços do systemd do seu usuário:
- uma **entrada única** no navegador, com login, em `http://localhost:8780`;
- um **pacote** por projeto, cada um com os seus processos, o seu banco e as suas credenciais;
- os **agentes de IA**, que trabalham na pasta do projeto com as ferramentas do Claude Code e pedem permissão na tela.

## Requisitos
- Linux com systemd e `apt`, `dnf` ou `pacman`.
- `git` e `curl`.
- `sudo`, pedido uma vez: instala e liga o Postgres e mantém os serviços do seu usuário no ar depois que você sai da sessão (`loginctl enable-linger`).
- Acesso a um modelo Claude, por um destes caminhos:
  - o login do Claude Code nesta máquina (rode `claude` uma vez e entre com a sua conta);
  - uma chave da API da Anthropic, que você cola na tela do primeiro acesso;
  - Claude no Bedrock ou no Vertex, declarado no `.mise.toml` da pasta do pacote (`CLAUDE_CODE_USE_BEDROCK = "1"`, o perfil da AWS e assim por diante).

O Atlas nunca pede a senha da sua conta do Claude, e não lê, não guarda e não repassa o token de assinatura do Claude Code.

macOS e Windows ainda não são atendidos.

## Instalar
```bash
git clone https://github.com/fmirandatech/atlas-sre.git
cd atlas-sre
./instalar.sh
```

O instalador diz o que faz em cada etapa:
1. confere a máquina (Linux, systemd, gerenciador de pacotes);
2. instala o Node 24 para o seu usuário, pelo [mise](https://mise.jdx.dev). O Node do sistema não é usado: em algumas distribuições ele vem sem suporte a TypeScript, e o Atlas roda TypeScript direto;
3. instala e liga o Postgres, se faltar;
4. cria o usuário de administração do banco, sem superusuário e com senha gerada. Você não digita nem vê senha: ela fica em `~/.config/atlas/secrets-admin.env`, legível só pelo seu usuário;
5. instala as dependências e monta a interface;
6. instala os serviços, liga a entrada única e cria o pacote **Atlas**, a sala de controle onde você conversa com o agente que ajuda a configurar o resto.

No fim, ele mostra `Pronto. Abra http://localhost:8780`. Rodar o `./instalar.sh` de novo é seguro: ele confere o que já existe e continua de onde parou.

## Primeiro acesso
Em `http://localhost:8780`:
1. **Crie a sua conta.** A primeira é a do administrador. A senha precisa de pelo menos 12 caracteres.
2. **Escolha o seu papel** (DevOps/SRE, desenvolvedor, tech lead, arquiteto, gerente ou outro). Ele decide com quais painéis a sua tela inicial começa.
3. **Conecte o seu agente.** O Atlas procura o login do Claude Code na máquina e testa a conexão. Sem login, a tela mostra como instalar o Claude Code, ou você cola uma chave da API.
4. **Converse com o Copiloto.** Um agente do próprio Atlas recebe você e oferece transformar uma das suas pastas de projeto (ou um repositório que ele clona para você) no seu primeiro pacote, e montar uma equipe para ele. Toda mudança que ele propõe espera a sua confirmação na tela. Prefere formulário? Dá para criar o pacote digitando o caminho de uma pasta na mesma tela.

:::caution[TODO: capturas de tela]
Faltam as capturas do primeiro acesso, feitas numa VM de teste com dados inventados:
- a tela de criar a conta de administrador;
- a escolha do papel;
- a tela "Conecte o seu agente", com o login detectado;
- a primeira conversa com o Copiloto propondo um pacote.
:::

Depois, abra o pacote, vá a **Missões**, escolha um agente e peça algo. "Me explique este projeto" é uma boa primeira missão.

## Próximos passos
- [Atualizar](/pt-br/docs/update/) uma instalação existente.
- [Onde fica cada coisa](/pt-br/docs/reference/files-and-services/): arquivos, serviços e registros.
- [Acesso de outros aparelhos](/pt-br/docs/guides/remote-access/), com um proxy TLS na frente.
- A instalação manual, para quem prefere montar à mão ou está desenvolvendo, está em `deploy/DEPLOY.md` no repositório.
