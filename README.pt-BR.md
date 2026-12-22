<div align="center">

# Atlas SRE

**Uma ponte de comando para os seus agentes de IA: você é o líder técnico, eles são a equipe.**

O Atlas SRE (ou só Atlas) é uma interface web local em que engenheiros despacham missões para uma equipe de agentes de código e de operações, respondem aos pedidos de permissão deles e guardam uma trilha de auditoria de tudo o que foi feito. Roda na sua máquina, com o Claude Code como motor.

[![Licença](https://img.shields.io/badge/licen%C3%A7a-Apache--2.0-blue)](LICENSE)
[![Node](https://img.shields.io/badge/node-22.18%2B-3c873a)](docs/INSTALAR.md)
[![Plataforma](https://img.shields.io/badge/plataforma-Linux%20%2B%20systemd-informational)](#início-rápido)
[![Estado](https://img.shields.io/badge/estado-beta-orange)](#roteiro)

[English](README.md) · **Português (Brasil)**

<img src="docs/assets/hero.png" alt="A tela inicial do Atlas: a equipe no topo, as missões em andamento e um pedido de permissão esperando resposta" width="900">

</div>

> [!NOTE]
> O Atlas está em beta. A interface e a documentação estão em português do Brasil.

## Por que o Atlas

Um agente de código no terminal é ótimo para uma tarefa num projeto. O problema começa quando são vários agentes em vários projetos: os pedidos de permissão se acumulam em terminais que você não está olhando, ninguém lembra qual agente mudou o quê, e as credenciais de um projeto ficam a um `cd` das de outro.

O Atlas não substitui o agente. Ele dá ao agente uma ponte:

- **Uma equipe no lugar de um prompt.** Cada projeto tem agentes com nome, cargo e um teto para a liberdade que podem receber.
- **Permissões onde você enxerga.** O que o Claude Code perguntaria no terminal vira um cartão no navegador, com o comando completo ou a diferença da edição.
- **Uma trilha de tudo.** Cada comando, edição, leitura, busca e decisão de permissão fica registrado por missão, com busca e exportação.
- **Isolamento entre projetos.** Cada projeto é um *pacote*, com processos, banco, credenciais e pasta de trabalho próprios.

## Como ele é

<p align="center"><img src="docs/assets/demo.gif" alt="Um passeio curto: a tela inicial, iniciar uma missão, aprovar um pedido de permissão, a trilha e a troca de tema" width="820"></p>

| | |
|---|---|
| <img src="docs/assets/central.png" alt="Central: a tela inicial, com os painéis escolhidos pelo seu papel" width="440"> | <img src="docs/assets/missao.png" alt="Uma missão: a conversa com o agente, as ferramentas que ele usou e um cartão de permissão" width="440"> |
| **Central:** painéis escolhidos pelo seu papel, que você pode remontar. | **Missão:** conversa ao vivo, ferramentas usadas e cartões de permissão. |
| <img src="docs/assets/trilha.png" alt="Trilha: a trilha de auditoria, filtrada por período e tipo, com os botões de exportar" width="440"> | <img src="docs/assets/temas.png" alt="A mesma tela no tema padrão e no tema de console de nave" width="440"> |
| **Trilha:** o que os agentes fizeram, com filtros e exportação. | **Temas:** o visual padrão e o console de bordo. |

## Início rápido

**Você precisa de:**

- Linux com systemd, e `apt`, `dnf` ou `pacman` (o instalador usa um deles para instalar o Postgres);
- `git` e `curl`;
- `sudo`, pedido uma vez, para instalar e ligar o Postgres e para manter os serviços do seu usuário no ar depois que você sai da sessão;
- acesso a um modelo Claude: o login do [Claude Code](https://code.claude.com/docs/en/quickstart) nesta máquina, ou uma chave da API da Anthropic.

macOS e Windows ainda não são atendidos (veja o [roteiro](#roteiro)).

```bash
git clone https://github.com/fmirandatech/atlas-sre.git
cd atlas-sre
./instalar.sh
```

O instalador diz o que está fazendo em cada etapa. Ele instala o Node 24 para o seu usuário (pelo [mise](https://mise.jdx.dev)), instala o Postgres se faltar, cria um usuário de administração do Postgres para o Atlas com senhas geradas (você não digita nem vê nenhuma), monta a interface e liga os serviços. Rodar de novo é seguro: ele continua de onde parou.

Depois, abra **http://localhost:8780** e siga as telas do primeiro acesso:

1. **Crie a sua conta.** A primeira é a do administrador.
2. **Escolha o seu papel** (DevOps/SRE, desenvolvedor, tech lead, arquiteto, gerente ou outro). Ele decide com o que a sua tela inicial começa.
3. **Conecte o seu agente.** O Atlas detecta o login do Claude Code na máquina e testa a conexão, ou você cola uma chave da API.
4. **Converse com o Copiloto.** Um agente do próprio Atlas, que conhece o Atlas, recebe você e oferece transformar uma das suas pastas de projeto (ou um repositório que ele clona para você) no seu primeiro pacote, e montar uma equipe para ele. Toda mudança que ele propõe espera a sua confirmação na tela. Prefere formulário? Dá para criar o pacote digitando o caminho de uma pasta.

A partir daí: abra o pacote, vá a **Missões**, escolha um agente e peça algo. "Me explique este projeto" é uma boa primeira missão.

Outras formas de instalar, os arquivos de configuração e como pôr o Atlas atrás de TLS para outros aparelhos: [docs/INSTALAR.md](docs/INSTALAR.md).

## Como funciona

```mermaid
flowchart LR
  voce(["Você, no navegador"]) --> entrada

  subgraph maquina["A sua máquina: todo serviço escuta em 127.0.0.1"]
    entrada["atlas-entrada<br/>um endereço só, porta 8780<br/>login, contas, roteamento"]
    edb[("contas e<br/>preferências")]
    entrada --- edb

    subgraph pkg["Um pacote: uma pasta de projeto, isolada das outras"]
      web["atlas-web<br/>serve a interface<br/>e as leituras"]
      core["atlas-core<br/>missões, cartões de permissão,<br/>equipe, trilha"]
      db[("o banco Postgres<br/>deste pacote")]
      agente["Agente<br/>Claude Agent SDK,<br/>rodando na pasta do projeto"]
      ferramentas["Ferramentas nativas: terminal, ler, editar, buscar<br/>MCP do Atlas e o .mcp.json do projeto"]
      web --> core
      core --- db
      core -->|despacha| agente
      agente -->|usa| ferramentas
      agente -.->|pede permissão| core
    end

    entrada --> web
    entrada --> core
  end

  agente --> modelo["Provedor do modelo<br/>o seu login do Claude ou a chave da API"]
```

- **Entrada (`atlas-entrada`).** O único endereço que você abre. Cuida do login e das contas, mostra a cada conta só os pacotes liberados para ela e repassa os pedidos ao pacote certo. Ela mesma não executa nada.
- **Pacote.** Uma pasta de projeto registrada no Atlas. Cada pacote tem os seus processos `atlas-core` e `atlas-web`, o seu banco e usuário do Postgres e o seu ambiente. O que o Atlas guarda na pasta fica em `.atlas/` (as definições do pacote e a equipe).
- **Núcleo (`atlas-core`).** O único processo que age. Enfileira e roda as missões, transforma os pedidos de permissão do agente em cartões e registra os eventos.
- **Agente.** Uma missão roda o Claude Agent SDK na pasta do pacote, como o Claude Code rodaria ali no seu terminal: o mesmo `CLAUDE.md`, as mesmas skills, hooks e regras de permissão.
- **Trilha.** Sai dos eventos da missão: nada do que o agente faz por uma ferramenta passa por fora dela.

## Recursos

- **Equipe por projeto.** Um arquivo Markdown por agente em `.atlas/agentes/`, no formato dos agentes do Claude Code mais cargo, cor e modo máximo. Os agentes que já estão no `.claude/agents` do projeto entram na equipe como estão. Um [catálogo](catalogo/agentes) com onze agentes prontos (implementador, revisor de merge request, testes, documentador, vigia de pipeline, auditor de segurança e outros) é sugerido conforme o seu papel.
- **Missões que você conduz.** Acompanhe ao vivo o que o agente lê, roda e conclui. Mande uma mensagem no meio da missão, interrompa, troque o modo de permissão com ela rodando, anexe arquivos, cite caminhos com `@`. Um teto de custo e um limite de turnos por missão protegem contra laços.
- **Modos de permissão com nomes claros.** Pergunta antes de mudar (padrão), aceita edições, só planeja, planeja e executa, o classificador do modelo decide, ou livre. O modo máximo de um agente limita o que qualquer missão dele pode receber.
- **Cartões de permissão.** Permitir uma vez, permitir sempre neste pacote, ou negar com um motivo que volta ao agente. O "sempre" grava a regra no `.claude/settings.local.json` da pasta, e o Claude Code no seu terminal passa a seguir a mesma regra.
- **Cópias de trabalho isoladas.** Os agentes que escrevem código (o implementador e o de testes) trabalham num `git worktree`, num branch novo, fora da sua pasta. A sua pasta, o seu branch e as suas mudanças não commitadas não são tocados. O modo máximo do implementador aceita edições, mas continua perguntando antes de comandos como o push ou a abertura de um merge request, e o merge é sempre seu.
- **Trilha de auditoria.** Um painel de trilha em cada missão e uma tela de trilha por pacote, com filtro por período, tipo e texto, e exportação em CSV e JSON. Cada permissão mostra a conta que respondeu.
- **Uma tela inicial por pessoa.** Os painéis seguem o seu papel e podem ser reordenados; um painel só aparece onde o pacote tem dados para ele. Com um remoto no GitHub ou no GitLab e o `gh` ou o `glab` com login, aparecem os pull requests esperando a sua revisão, os seus, os parados, o CI do branch principal e as issues da sprint atual.
- **Integrações à vista.** Para cada pacote, uma tela mostra o repositório e o estado do CLI, onde o projeto organiza o trabalho e quais servidores MCP os agentes recebem, com um interruptor para desligar cada um naquele pacote.
- **Contas.** Um administrador e contas de operador que só veem os pacotes liberados para elas.
- **Pedidos entre pacotes.** Um agente de um pacote pode pedir algo a outro pacote, mesmo quando as pessoas de cada lado são diferentes. Uma pessoa aprova cada passo: o envio, a abertura da missão do outro lado (com o agente sugerido) e a liberação da resposta, que ela pode editar e que nunca leva segredo. O administrador abre o caminho nos dois lados. Veja [docs/PACOTES.md](docs/PACOTES.md).
- **Temas.** Dois embutidos, e os seus num arquivo YAML. Veja [Temas](#temas).
- **Extras de operações.** Quando o pacote tem fonte para elas, aparecem mais áreas: alertas, um vigia de pipelines de CI, serviços agendados, um inventário de infraestrutura e um mapa 3D dos ambientes. Um pacote também pode ser estendido com código; esse formato mais antigo está em [docs/PACOTES.md](docs/PACOTES.md).

## Segurança e privacidade

O Atlas entrega ferramentas de verdade a um agente de IA na sua máquina. Isto é o que ele faz e o que não faz a respeito.

**O que roda onde**

- Tudo roda na sua máquina, com o seu usuário, como serviços do systemd do usuário. O Atlas não tem telemetria própria.
- Todo serviço escuta em `127.0.0.1` por padrão. A entrada se recusa a escutar em outro endereço sem uma origem `https` configurada; chegar ao Atlas de outros aparelhos pede um proxy com TLS na frente ([docs/INSTALAR.md](docs/INSTALAR.md)).
- A entrada exige login. As senhas são guardadas como hash scrypt, com mínimo de 12 caracteres. Ainda não há login único (SSO) nem segundo fator.

**O que o Atlas não lê nem guarda**

- Ele nunca pede a senha da sua conta do Claude, e não lê, não guarda e não repassa o token de assinatura do Claude Code. Só confere que existe um login e deixa o SDK usá-lo.
- Se você preferir colar uma chave da API, ela fica em `~/.config/atlas/secrets.env`, legível só pelo seu usuário, e nunca volta ao navegador.
- As senhas de banco geradas ficam em `~/.config/atlas/`, também legíveis só pelo seu usuário. Nada secreto pertence ao repositório.

**O que o agente alcança**

- Os agentes usam as ferramentas nativas do harness (terminal, ler, editar, buscar) na pasta do pacote, sob as regras de permissão do próprio harness: as suas e as da pasta. O que essas regras não liberam vira um cartão para você responder. No modo "livre" nada é perguntado, e a tela avisa em vermelho.
- O processo do agente começa com um ambiente limpo: uma lista curta de variáveis básicas mais o que a configuração do `mise` do próprio pacote declara. As variáveis internas do Atlas e tudo o que estiver nos arquivos `.env` da pasta ficam de fora.
- As missões recebem o servidor MCP do Atlas e os do `.mcp.json` do projeto. Os servidores MCP do seu Claude Code pessoal ficam de fora, a menos que você libere um para um pacote específico.
- Isolamento de pacote quer dizer processos, bancos, credenciais e pastas de trabalho separados. Não é um sandbox: o agente roda com o seu usuário, e as regras de permissão são o que fica entre ele e o resto dos seus arquivos. Defina-as com isso em mente.
- As ferramentas de infraestrutura do próprio Atlas (rodar um comando por SSH, rodar uma ação de um catálogo) têm um portão mais rígido: o primeiro acesso a cada host numa missão pede autorização, mudança pede sempre, comando destrutivo é negado, e o executor de ações começa em modo sombra, em que só registra o que faria.

**O que sai da sua máquina**

- Os prompts, os arquivos que o agente lê e a saída dos comandos que ele roda vão para o seu provedor de modelo, exatamente como iriam com o Claude Code no terminal. O seu `~/.claude/CLAUDE.md` pessoal, se existir, entra nas instruções do agente.
- Uma vez por dia, o Atlas pede ao GitHub a lista pública das versões dele, para avisar o administrador quando há uma nova. O pedido não leva nada sobre a sua instalação, e dá para desligar na Configuração.
- Qualquer outra coisa só sai pelas ferramentas que você conectou: os CLIs `gh` e `glab`, os servidores MCP e os comandos que o agente rodar.

Achou uma vulnerabilidade? Veja o [SECURITY.md](SECURITY.md).

## Temas

Um tema muda a cara do Atlas e os nomes que ele usa: cores, fontes, formas, movimento, o conjunto de ícones e os nomes das áreas. O Atlas traz dois:

- **Atlas** (padrão): sóbrio e escuro, com o espaço como um toque sutil.
- **Console de bordo:** moldura em L, rótulos em maiúsculas e vocabulário de bordo, em que a tela inicial é a "Ponte" e a equipe é a "Tripulação".

O seu tema é um único `tema.yaml` em `~/.config/atlas/temas/<id>/`. Tema é só declarativo: os valores são conferidos contra listas fechadas, sem CSS, script, imagem nem endereço, de modo que um tema muda como o Atlas aparece, e não o que ele faz. Comece pelo [tema de exemplo](docs/exemplos/tema-exemplo/tema.yaml) e escolha o tema em Configuração › Atlas › Aparência, com prévia na hora. O guia completo é o [docs/TEMAS.md](docs/TEMAS.md).

O Atlas respeita o "reduzir movimento" do sistema, e cada pessoa também pode desligar o movimento.

## Roteiro

Planejado ou pela metade. Nada aqui tem data prometida. Cada item aponta para a sua issue.

O Atlas é uma ponte de comando montada de um jeito para cada papel: DevOps/SRE, dev, tech lead, arquiteto e gerente. A camada de operações é a montagem de DevOps/SRE, e as outras montagens devem chegar à mesma profundidade.

**Agora: fechar a beta**
- **Homologação da beta e a primeira versão,** `v0.1.0`, com CHANGELOG e notas da versão ([#30](https://github.com/fmirandatech/atlas-sre/issues/30), [#38](https://github.com/fmirandatech/atlas-sre/issues/38)).
- **Isolamento de pacote mais forte.** Manter os agentes longe dos segredos do próprio Atlas, em qualquer modo, e depois separar os pacotes além das regras do harness, por exemplo com um usuário Unix por pacote ([#26](https://github.com/fmirandatech/atlas-sre/issues/26)).
- **Mensageiro.** Um agente de um pacote manda um pedido a outro pacote. Uma pessoa aprova de cada lado, e só a resposta aprovada volta ([#15](https://github.com/fmirandatech/atlas-sre/issues/15); os passos seguintes na [#33](https://github.com/fmirandatech/atlas-sre/issues/33)).
- **Site e documentação bilíngue** ([#35](https://github.com/fmirandatech/atlas-sre/issues/35)).

**Depois**
- **O Atlas pelo terminal, para admins:** configuração por cartões que só um admin aprova ([#28](https://github.com/fmirandatech/atlas-sre/issues/28)), e uma chave presa ao pacote quando você assume uma sessão ([#27](https://github.com/fmirandatech/atlas-sre/issues/27)).
- **Uma conta de IA por pacote.** Quem trabalha para mais de uma empresa roda cada pacote com a conta daquela empresa (um login do Claude, uma chave de API ou um provedor de nuvem), ao mesmo tempo e sem misturar os contextos ([#44](https://github.com/fmirandatech/atlas-sre/issues/44)).
- **Assumir uma sessão de outro computador,** com um comando `atlas assumir` na sua própria máquina ([#8](https://github.com/fmirandatech/atlas-sre/issues/8)).
- **Interface bilíngue** (en-US e pt-BR), pelo catálogo de vocabulário ([#29](https://github.com/fmirandatech/atlas-sre/issues/29)).
- **Mais painéis por papel.** Para o arquiteto: registros de decisão de arquitetura, pull requests que tocam a arquitetura e dependências. Para o gerente: um resumo da semana entre pacotes e o custo de IA.

**Mais adiante**
- **Mais motores.** O OpenAI Codex como segundo motor, com os mesmos cartões de permissão. Um motor próprio experimental para outros provedores (Amazon Bedrock e APIs compatíveis com a da OpenAI) está no código, mas ainda não usa as ferramentas nativas.
- **macOS e Windows,** provavelmente por contêineres. Hoje não há nenhuma montagem de contêiner no repositório.
- **Instalação em uma linha** (`curl … | sh`).
- **Jira e Linear** como fontes do painel de sprint.
- **Login único e segundo fator** na entrada.
- **Agentes que chamam uns aos outros,** como o implementador pedindo ao revisor.
- **Pacotes só declarativos,** aposentando o formato de extensão por código.

## Como contribuir

Contribuições são bem-vindas: relatos de bug, ideias, temas, agentes para o catálogo e código. O [CONTRIBUTING.pt-BR.md](CONTRIBUTING.pt-BR.md) explica como rodar os testes e o que importa para o projeto. A versão curta:

```bash
npm ci
ATLAS_PACOTES= npm test
npm run ui:build
```

A documentação está em inglês e em português do Brasil. Issues, pull requests e comentários de código são em inglês; português é bem-vindo quando o título começa com `[pt-BR]`. Veja o [CONTRIBUTING.pt-BR.md](CONTRIBUTING.pt-BR.md).

## Comunidade

- **Comunidade:** [Latente](https://latente.aivertice.ai/), para conversar com outros usuários
- **Dúvidas e ideias:** [Discussions](https://github.com/fmirandatech/atlas-sre/discussions)
- **Bugs:** [Issues](https://github.com/fmirandatech/atlas-sre/issues)
- **Conduta:** [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## Licença

O Atlas SRE é distribuído sob a [Licença Apache 2.0](LICENSE). Veja também o arquivo [NOTICE](NOTICE).

## Agradecimentos

O Atlas se apoia no trabalho de outros:

- o [Claude Code](https://code.claude.com) e o Claude Agent SDK, o motor de toda missão;
- o [Model Context Protocol](https://modelcontextprotocol.io), pelas ferramentas que os agentes recebem;
- o [mise](https://mise.jdx.dev), pelo runtime e pelo ambiente de cada pacote;
- o [PostgreSQL](https://www.postgresql.org), o [Node.js](https://nodejs.org), o [React](https://react.dev), o [Vite](https://vite.dev) e o [three.js](https://threejs.org);
- as fontes Manrope, Saira Condensed e JetBrains Mono, incluídas sob a SIL Open Font License.

O Atlas é um projeto independente. Não é afiliado nem endossado pela Anthropic nem por nenhuma outra empresa citada aqui.
