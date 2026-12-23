# Changelog

## [0.1.0-beta.5](https://github.com/fmirandatech/atlas-sre/compare/v0.1.0-beta.4...v0.1.0-beta.5) (2026-12-23)


### English

**The version is now easy to find, and the check always answers.** The administrator sees the installed version at the end of the menu. Click it to read what is new, look for an update and install it.

- **procurar agora** ("check now") used to look broken when you already had the newest version. Now it always says what it found, and when.
- **ver o que mudou** ("see what changed") did nothing if the settings were open on another tab. Now it always takes you to the version panel.

### Português

**Ficou fácil achar a versão, e a busca sempre responde.** O administrador vê a versão instalada no fim do menu. Clique nela para ler as novidades, procurar uma atualização e instalar.

- O **procurar agora** parecia quebrado quando você já estava na versão mais nova. Agora ele sempre diz o que achou, e a que horas.
- O **ver o que mudou** não fazia nada se a Configuração estivesse aberta em outra aba. Agora sempre leva ao painel da versão.

### New

* **ui:** show the installed version in the menu ([3749c56](https://github.com/fmirandatech/atlas-sre/commit/3749c5638b6f645ded740601e4ff9573d469533c))


### Fixed

* **ui:** always answer when someone looks for a new version ([f44388f](https://github.com/fmirandatech/atlas-sre/commit/f44388f0022f33cc6692668ddbb1d8c3b704db7c))

## [0.1.0-beta.4](https://github.com/fmirandatech/atlas-sre/compare/v0.1.0-beta.3...v0.1.0-beta.4) (2026-12-23)


### English

**The first version you can install from the screen.** If you have beta.3, click **instalar e reiniciar** ("install and restart") in the notice and watch.

It also fixes a problem: if the folder of one package was moved or deleted, every package stopped at the next restart. Now only that one stops, and its log says which folder is missing.

### Português

**A primeira versão que dá para instalar pela tela.** Se você tem a beta.3, clique em **instalar e reiniciar** no aviso e acompanhe.

Ela também corrige um problema: se a pasta de um pacote fosse movida ou apagada, todos os pacotes paravam na próxima reinicialização. Agora só aquele para, e o log dele diz qual pasta falta.

### Fixed

* **pacotes:** a missing folder only stops its own package ([b1a1e53](https://github.com/fmirandatech/atlas-sre/commit/b1a1e5339515ba0e6e5212655ce300ffa079b559))

## [0.1.0-beta.3](https://github.com/fmirandatech/atlas-sre/compare/v0.1.0-beta.2...v0.1.0-beta.3) (2026-12-23)


### English

**Atlas now updates itself, when you say so.** The notice of a new version has a button, **instalar e reiniciar** ("install and restart"). Atlas makes a backup, installs the version and comes back by itself, usually in about a minute, while a window shows each step. If the new version does not work on your machine, it returns to the one you had and says why.

- With missions running, nothing is interrupted: you can have it install when they finish.
- The button only shows for versions signed by the maintainer, and only the administrator sees it. Nothing is installed without a click.
- Prefer the terminal? `./atualizar.sh` does the same.
- Configuração › Atlas (settings) now also shows what changed in the version you have and in the ones before it.

**To get to this version**, use the terminal one last time: `git pull` and `./instalar.sh`, in the Atlas folder. The button works from the next version on.

### Português

**O Atlas agora se atualiza sozinho, quando você mandar.** O aviso de versão nova tem um botão, **instalar e reiniciar**. O Atlas faz o backup, instala a versão e volta sozinho, em geral em cerca de um minuto, com uma janela mostrando cada etapa. Se a versão nova não funcionar na sua máquina, ele volta para a que você tinha e diz por quê.

- Com missões em andamento, nada é interrompido: dá para mandar instalar quando elas terminarem.
- O botão só aparece para versões assinadas pelo mantenedor, e só o administrador vê. Nada é instalado sem um clique.
- Prefere o terminal? O `./atualizar.sh` faz o mesmo.
- Configuração › Atlas agora também mostra o que mudou na versão que você tem e nas anteriores.

**Para chegar a esta versão**, use o terminal uma última vez: `git pull` e `./instalar.sh`, na pasta do Atlas. O botão funciona a partir da próxima versão.

### New

* **atualizar:** trust the maintainer's release key ([ebbe84a](https://github.com/fmirandatech/atlas-sre/commit/ebbe84a09d3bc508d5301c362b1a236747066481)), refs [#53](https://github.com/fmirandatech/atlas-sre/issues/53)
* **atualizar:** update to a signed release, with backup and automatic return ([271acd9](https://github.com/fmirandatech/atlas-sre/commit/271acd98225da883629577da0a08370049cf2056)), refs [#53](https://github.com/fmirandatech/atlas-sre/issues/53)
* **ui:** install a new version from the screen and follow it ([946fe15](https://github.com/fmirandatech/atlas-sre/commit/946fe15f9af78da161c98d35031caee8f507752c)), refs [#53](https://github.com/fmirandatech/atlas-sre/issues/53)


### Fixed

* **atualizar:** notice a failing service early and show a readable reason ([a8aecb5](https://github.com/fmirandatech/atlas-sre/commit/a8aecb5d09a99c51cc1fc27a5d049c3c01bada94))
* **atualizar:** one service cannot hold the way back ([625839d](https://github.com/fmirandatech/atlas-sre/commit/625839dd54ddf7a4e264237c6b68e617ef710215))
* **ui:** do not reload under someone who is writing ([cf1ecbe](https://github.com/fmirandatech/atlas-sre/commit/cf1ecbeb996cc7c8948433faf3f67a72e7cb2794))

## [0.1.0-beta.2](https://github.com/fmirandatech/atlas-sre/compare/v0.1.0-beta.1...v0.1.0-beta.2) (2026-12-22)

### English

**Atlas now tells you when a new version is out.** The administrator sees a notice at the top of the screen and in the bell, reads what changed, and chooses to look now or leave it for later. In Configuração › Atlas (settings) you can check right away, choose between final and beta versions, or turn the check off.

Updating is still done in the terminal. The update button is the next step.

### Português

**O Atlas agora avisa quando sai uma versão nova.** O administrador vê o aviso no topo da tela e no sino, lê o que mudou e escolhe ver agora ou deixar para depois. Em Configuração › Atlas dá para procurar na hora, escolher entre versões finais e beta, ou desligar a busca.

A atualização ainda é feita pelo terminal. O botão de atualizar é o próximo passo.

### New

* **entrada:** tell the administrator when a new version is out ([038672a](https://github.com/fmirandatech/atlas-sre/commit/038672a228582529f3290cf9179eea82eadbe275)), refs [#53](https://github.com/fmirandatech/atlas-sre/issues/53)

## 0.1.0-beta.1 (2026-12-22)

The first published version of Atlas SRE. It is a beta: try it, and tell us what breaks. *[Português abaixo](#português)*

### English

Atlas SRE is a command bridge for your AI agents. You dispatch missions to a crew of agents, answer their permission requests on screen, and keep a trail of what they did. It runs on your machine, with Claude Code as the engine.

**What you get**

- **A crew per project.** Agents with a name, a job and a ceiling on how much freedom they can get, plus a catalog of ready-made ones.
- **Missions you steer.** Follow the agent live, send a message halfway, interrupt, continue, or ask for a plan first and approve it.
- **Permissions as cards.** What Claude Code would ask in the terminal shows up in the browser, with the full command or the diff. A person answers.
- **An audit trail.** Commands, edits, reads and decisions are recorded per mission, with filters and export.
- **Packages.** Each project has its own processes, database, credentials and working folder. An agent can ask something of another package, and a person approves each step.
- **Atlas from the terminal.** The `atlas` command lets the AI in your terminal use Atlas with your account.
- **Themes.** Two built in, and yours in a YAML file.

**Good to know before installing**

- It needs Linux with systemd, and a Claude Code login or an Anthropic API key. macOS and Windows are not supported yet.
- The interface is in Brazilian Portuguese. English is on the roadmap.
- Packages are separated, but they are not a sandbox: agents run as your user, under the permission rules.
- Updating is still done in the terminal, with `git pull` and `./instalar.sh`.

**If you already ran Atlas from the code:** the mode that approved changes automatically outside production is gone. Packages that used it now propose, and a person answers.

[Install](https://github.com/fmirandatech/atlas-sre#quick-start) · [Report a problem](https://github.com/fmirandatech/atlas-sre/issues/new/choose) · [Report a vulnerability](https://github.com/fmirandatech/atlas-sre/blob/main/SECURITY.md)

### Português

O Atlas SRE é uma ponte de comando para os seus agentes de IA. Você despacha missões para uma equipe de agentes, responde aos pedidos de permissão na tela e guarda uma trilha do que eles fizeram. Roda na sua máquina, com o Claude Code como motor.

**O que você encontra**

- **Uma equipe por projeto.** Agentes com nome, cargo e um teto para a liberdade que podem receber, e um catálogo de agentes prontos.
- **Missões que você conduz.** Acompanhe o agente ao vivo, mande uma mensagem no meio, interrompa, continue, ou peça antes um plano e aprove.
- **Permissões em cartões.** O que o Claude Code perguntaria no terminal aparece no navegador, com o comando completo ou a diferença da edição. Quem responde é uma pessoa.
- **Uma trilha de auditoria.** Comandos, edições, leituras e decisões ficam registrados por missão, com filtros e exportação.
- **Pacotes.** Cada projeto tem processos, banco, credenciais e pasta de trabalho próprios. Um agente pode pedir algo a outro pacote, e uma pessoa aprova cada passo.
- **O Atlas pelo terminal.** O comando `atlas` deixa a IA do seu terminal usar o Atlas com a sua conta.
- **Temas.** Dois embutidos, e o seu num arquivo YAML.

**Bom saber antes de instalar**

- Precisa de Linux com systemd e de um login do Claude Code ou uma chave da API da Anthropic. macOS e Windows ainda não são atendidos.
- A interface está em português do Brasil. O inglês está no roteiro.
- Os pacotes são separados, mas não são um sandbox: os agentes rodam com o seu usuário, sob as regras de permissão.
- A atualização ainda é feita no terminal, com `git pull` e `./instalar.sh`.

**Se você já rodava o Atlas pelo código:** o modo que aprovava mudanças sozinho fora de produção saiu. Os pacotes que o usavam agora propõem, e uma pessoa responde.

[Instalar](https://github.com/fmirandatech/atlas-sre/blob/main/README.pt-BR.md#início-rápido) · [Relatar um problema](https://github.com/fmirandatech/atlas-sre/issues/new/choose) · [Relatar uma vulnerabilidade](https://github.com/fmirandatech/atlas-sre/blob/main/SECURITY.md)
