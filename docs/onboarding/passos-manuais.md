# Passos manuais para chegar ao primeiro uso

O que uma pessoa ainda faz **à mão** entre baixar o Atlas e despachar a primeira missão. A lista é uma meta: cada item deve virar automático, sumir ou ficar explicado na tela. Ela é conferida a cada teste de instalação numa máquina limpa.

## Hoje, com o `./instalar.sh`
Medido numa VM Ubuntu limpa, sem Node, Postgres nem mise: cerca de 1 min 50 s na primeira vez e 33 s ao rodar de novo.

| # | O que a pessoa faz à mão | Situação |
|---|---|---|
| 1 | Baixar o código (`git clone`) | Continua, até existir a instalação em uma linha |
| 2 | Rodar `./instalar.sh` | É o comando único |
| 3 | Digitar a senha do `sudo` uma vez | Necessário, para o Postgres e para manter os serviços no ar; o instalador avisa antes e explica para quê |
| 4 | Abrir `http://localhost:8780` | Automático quando há ambiente gráfico |
| 5 | Criar a própria conta | Necessário: é a conta dela |
| 6 | Escolher o papel | Na tela, com um clique |
| 7 | Conectar o agente | Na tela: testar o login do Claude Code que já existe, colar uma chave da API ou seguir o comando para instalar o Claude Code e entrar |
| 8 | Criar o primeiro pacote | Na tela: conversando com o agente do Atlas ou digitando o caminho de uma pasta |

## O que o instalador passou a resolver
Antes do `./instalar.sh`, uma instalação limpa pedia 19 passos à mão. Os que mais atrapalhavam, e o que foi feito com cada um:

| Problema | Como ficou |
|---|---|
| O Node do gerenciador de pacotes de algumas distribuições vem sem suporte a TypeScript, e o Atlas não subia | O instalador traz o Node 24 pelo mise, só para o usuário |
| Criar usuário e banco no Postgres e inventar senhas | O instalador cria e gera as senhas; ninguém digita nem vê |
| Manter os serviços no ar depois de sair da sessão (`loginctl enable-linger`) | O instalador faz, com o `sudo` pedido uma vez |
| Ligar a entrada e o banco dela por comandos separados | O instalador liga |
| Depois do login, não havia pacote nenhum nem tela para criar o primeiro | A instalação cria o pacote Atlas, e o primeiro acesso oferece criar o pacote do projeto |
| Nenhuma tela dizia que era preciso um login de IA | O passo "Conecte o seu agente" detecta, explica e testa |

## Ao testar uma instalação
Anote aqui todo passo que você precisou fazer à mão e que não está na primeira tabela: é um defeito do instalador ou do primeiro acesso.
