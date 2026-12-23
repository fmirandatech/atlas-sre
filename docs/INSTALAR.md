# Instalar o Atlas SRE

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
Em uma linha:
```bash
curl -fsSL https://atlas.postbridges.io/install.sh | bash
```
Esse script ([leia antes, se quiser](https://atlas.postbridges.io/install.sh)) baixa o repositório em `~/atlas-sre`, ou atualiza se ele já estiver lá, e roda o `./instalar.sh`. Para usar outra pasta: `curl -fsSL https://atlas.postbridges.io/install.sh | ATLAS_DIR=~/src/atlas bash`.

Ou, passo a passo:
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

## Atualizar
Na pasta do Atlas:
```bash
git pull
./instalar.sh
```
Quando sai uma versão nova, o administrador vê um aviso no topo da tela e no sino, com o que mudou. Em **Configuração › Atlas** ficam a versão instalada, o botão para procurar na hora, a escolha entre só as versões finais ou também as de teste, e a opção de desligar a busca. O Atlas pergunta ao GitHub uma vez por dia quais versões foram publicadas e não envia nada sobre a sua instalação no pedido.

### Com backup e volta automática
Pela tela, em **Configuração › Atlas** ou no próprio aviso, clique em **instalar e reiniciar**. Só o administrador vê o botão, e uma janela mostra o andamento. A versão instalada, no fim do menu, leva direto para lá. Pelo terminal, na pasta do Atlas:
```bash
./atualizar.sh
```

Ele mostra o que muda, pergunta e então instala a versão publicada mais nova, sem `sudo`:
1. Com o Atlas no ar, baixa a versão, confere a assinatura do mantenedor e prepara tudo numa pasta à parte. Se algo falhar aqui, nada mudou.
2. Faz o backup dos bancos e da configuração em `~/.local/state/atlas/backups`. Essa pasta tem senhas e só o seu usuário a lê. O Atlas não apaga backups: remova os antigos quando quiser.
3. Troca a versão, com o Atlas fora do ar por alguns segundos, e confere se tudo subiu. Se não subiu, ou se a máquina desligou no meio, ele volta sozinho para a versão anterior.

Se houver missão em andamento, ele não começa. Com `./atualizar.sh --quando-terminarem`, ele espera as missões acabarem. O backup do banco nunca é restaurado sozinho: para isso, use `pg_restore`.

Ele se recusa a atualizar uma pasta com mudanças suas nos arquivos do projeto ou uma versão sem assinatura válida. Algumas versões precisam do `sudo`; nesse caso ele avisa, e o caminho é o `git pull` com o `./instalar.sh`. Para ver os detalhes: `journalctl --user -u atlas-atualizar`.

### Pelo instalador
O instalador atualiza as dependências, a interface, os serviços e o banco de cada pacote ligado, e reinicia tudo com o código novo. As suas contas, missões, pacotes e configurações ficam como estão. Se houver missão em andamento, ele para antes e avisa, para não interromper o agente.

Os arquivos dos serviços em `~/.config/systemd/user/atlas-*` são do instalador: quando um muda, a versão anterior fica ao lado, com `.antes` no nome. Para ajustar um serviço sem perder o ajuste na próxima atualização, use `systemctl --user edit <serviço>`.

Se você instalar numa pasta nova no lugar da antiga, copie antes o `atlas.config.yaml` e o `config.env` da pasta antiga para a nova: as escolhas desta instalação ficam neles.

## Primeiro acesso
Em `http://localhost:8780`:
1. **Crie a sua conta.** A primeira é a do administrador. A senha precisa de pelo menos 12 caracteres.
2. **Escolha o seu papel.** Ele decide com quais painéis a sua tela inicial começa.
3. **Conecte o seu agente.** O Atlas procura o login do Claude Code na máquina e testa a conexão. Sem login, a tela mostra como instalar o Claude Code, ou você cola uma chave da API.
4. **Crie o primeiro pacote.** Conversando com o agente do Atlas, ou digitando o caminho de uma pasta de projeto na mesma tela.

Depois, abra o pacote, vá a **Missões**, escolha um agente e peça algo.

![A Central logo depois do primeiro acesso, com os primeiros passos: o agente conectado, criar o pacote de um projeto e responder um pedido de permissão](assets/primeiros-passos.png)

## Onde fica cada coisa

| Caminho | O que é |
|---|---|
| `~/.config/atlas/pacotes.yaml` | o registro dos pacotes: pasta, banco e portas de cada um |
| `~/.config/atlas/entrada.env` | a configuração da entrada única (origem, endereço) |
| `~/.config/atlas/secrets-admin.env` | a credencial de administração do Postgres, usada só pelo provisionador de pacotes |
| `~/.config/atlas/secrets-<id>.env` | a credencial do banco de cada pacote |
| `~/.config/atlas/secrets.env` | a chave da API, se você colou uma |
| `~/.config/atlas/temas/` | os seus temas (`docs/TEMAS.md`) |
| `~/.local/share/atlas/casa` | a pasta do pacote Atlas, a sala de controle |
| `~/.local/share/atlas/trabalho/` | as cópias de trabalho dos agentes que escrevem código |
| `<pasta do projeto>/.atlas/` | as definições do pacote e a equipe de agentes dele |

Os arquivos de `~/.config/atlas/` com segredo têm permissão 600. Nenhum deles entra em repositório.

## Serviços

| Serviço | O que faz |
|---|---|
| `atlas-entrada` | o endereço único: login, contas e o repasse ao pacote certo |
| `atlas-core@<id>` | o núcleo de um pacote: missões, cartões de permissão, equipe e trilha |
| `atlas-web@<id>` | serve a interface e as leituras de um pacote |
| `atlas-provisionar@<id>` | roda uma vez por pacote: cria o usuário e o banco dele e liga os dois serviços acima |

```bash
systemctl --user list-units 'atlas*'        # o que está rodando
journalctl --user -u atlas-entrada -f       # os registros da entrada
journalctl --user -u atlas-core@<id> -f     # os registros do núcleo de um pacote
```

Os serviços agendados de um pacote (sensores, relatórios) não são ligados pelo instalador. Ligue um a um, pela interface ou com `systemctl --user enable --now <timer>`.

Se o seu ambiente precisa de variáveis extras nos serviços de um pacote (uma autoridade certificadora interna, um proxy), coloque-as em `~/.config/atlas/ambiente-<id>.env`.

## Contas e pacotes
- As contas se criam em Configuração › Contas. O administrador vê todos os pacotes; uma conta de operador vê só os pacotes liberados para ela.
- Os pacotes se criam em Configuração › Pacotes, ou pela conversa com o agente do Atlas. Cada pacote novo ganha um banco e serviços próprios.

## Usar o Atlas de um terminal

Com o comando `atlas`, uma LLM no terminal (o Claude Code, o Herdr ou outra CLI que aceite MCP por stdio) usa o Atlas com os acessos da sua conta: vê os seus pacotes e agentes, acompanha missões e pede para abrir uma missão ou mandar uma mensagem a uma. O que muda alguma coisa vira um cartão no Atlas, com o texto completo, e só uma pessoa aprova. A chave do terminal não responde cartão, não decide plano e não muda o modo de uma missão. Missão aberta pelo terminal nunca usa o modo "livre".

O instalador cria o comando em `~/.local/bin/atlas`. Se já houver outro programa com esse nome, o comando vira `atlas-sre`.

```sh
atlas conectar                      # nesta máquina (http://localhost:8780)
atlas conectar https://<o endereço do Atlas>
```

O comando mostra um código. Abra o endereço indicado, com o login da sua conta, digite o código e confira o nome do terminal, de onde veio o pedido e a conta com que ele vai agir. Depois disso, o comando oferece registrar o Atlas no Claude Code para todas as pastas. Em outra CLI, registre um servidor MCP por stdio chamado `atlas` com o comando que ele mostra.

- A chave fica em `~/.config/atlas/terminal.json`, só para o seu usuário. No Atlas, fica só o hash dela.
- A chave vale até ser desconectada ou ficar 90 dias sem uso. Trocar a senha ou desativar a conta desconecta todos os terminais.
- `atlas estado` mostra a conta e o endereço; `atlas desconectar` desliga este terminal. Em Configuração › Terminais você vê e desconecta os seus.
- Cada chamada do terminal a um pacote entra na trilha daquele pacote, com a sua conta e o nome do terminal.
- O endereço precisa ser `https`, ou `http` só na própria máquina.

**Sessão assumida.** Quando você assume a sessão de uma missão (no terminal, no tmux ou no Herdr), ela continua sendo a conversa daquele pacote, e o Atlas pode retomá-la depois com tudo o que ela leu. Por isso, nela, as ferramentas do `atlas` só leem o próprio pacote. Em outro pacote, ela pode abrir uma missão e recebe só o número e o link. Essa marca vai no comando de assumir (`ATLAS_SESSAO_PACOTE`): quem roda `claude --resume` à mão, sem ele, fica sem essa proteção, e uma aba do Herdr aberta antes desta versão também. Essa restrição é uma cortesia do programa `atlas`, não um limite garantido pelo Atlas: a chave vale para todos os pacotes da conta, fica num arquivo do seu usuário, e um agente com comandos liberados no terminal consegue lê-la e chamar a entrada direto. Não libere leitura de `~/.config/atlas` para os agentes.

## Acesso de outros aparelhos
Por padrão, tudo escuta só em `127.0.0.1`. Para chegar ao Atlas de outro aparelho, ponha um proxy com TLS na frente da entrada. A entrada se recusa a escutar fora da máquina sem uma origem `https`.

**Na rede local (celular e tablet na mesma rede):** deixe a entrada em `127.0.0.1:8780`, ponha o Caddy escutando só no IP da rede com `tls internal` (o aparelho avisa sobre o certificado na primeira vez) e acrescente ao `~/.config/atlas/entrada.env`:
```
ATLAS_ENTRADA_ORIGENS_EXTRAS=https://<ip>:<porta>
ATLAS_ENTRADA_PROXY_CONFIAVEL=1
```
Depois rode `systemctl --user restart atlas-entrada`. A origem principal continua `http://localhost:8780`. Libere no firewall só a faixa da rede. Se você ainda não criou a conta de administrador, crie com `./criar-admin.sh`, na pasta do Atlas: com o proxy ligado, a tela não cria a primeira conta.

**Num servidor com domínio:** deixe a entrada em `127.0.0.1:8780` e ponha o Caddy na frente (`deploy/Caddyfile.exemplo`). Ele obtém o certificado sozinho, só com um registro DNS comum apontando para o servidor. No `entrada.env`:
```
ATLAS_ENTRADA_ORIGEM=https://<seu domínio>
ATLAS_ENTRADA_PROXY_CONFIAVEL=1
```
Depois rode `systemctl --user restart atlas-entrada`. Os pacotes que já estavam no ar aceitam o endereço novo sem reiniciar; reinicie-os (`systemctl --user restart 'atlas-core@*' 'atlas-web@*'`) só para que os avisos e redirecionamentos deles também passem a usar o domínio.

Nesse caso o administrador é definido no servidor, com `./criar-admin.sh`, na pasta do Atlas (ele pergunta o nome e a senha). A tela de primeiro acesso só existe com a entrada fechada na própria máquina, para ninguém chegar antes de você.

**Com o proxy em outra máquina** (um Traefik ou um Caddy de outro servidor, que fala com a entrada pela rede): a entrada precisa escutar também no IP da rede, e então ela só pode acreditar no que vem do proxy. No `entrada.env`:
```
ATLAS_ENTRADA_ORIGEM=https://<o nome que o proxy atende>
ATLAS_ENTRADA_ENDERECO=127.0.0.1,<o IP desta máquina na rede do proxy>
ATLAS_ENTRADA_PROXY_CONFIAVEL=<o endereço de onde o proxy se conecta>
```
O `127.0.0.1` continua na lista porque o próprio Atlas fala com a entrada por ele: o Copiloto, o comando `atlas` nesta máquina e um Caddy local. Prefira essa lista a `0.0.0.0`: com `0.0.0.0`, a entrada também atende numa VPN ou nos contêineres desta máquina. Libere a porta no firewall só para o proxy.

**O que `ATLAS_ENTRADA_PROXY_CONFIAVEL` aceita.** Os cabeçalhos `X-Forwarded-For` e `X-Forwarded-Proto` dizem de onde veio o pedido e se ele chegou em `https`. A entrada só acredita neles quando a conexão vem de um proxy desta lista; de qualquer outro endereço, valem o endereço e o protocolo da própria conexão. Do `X-Forwarded-For` vale o último endereço, que é o que o proxy acrescentou.
- `1`: o proxy está nesta máquina (o Caddy dos exemplos acima).
- Endereços ou faixas, separados por vírgula, como `192.0.2.10` ou `192.0.2.0/24`: o proxy de outra máquina. A própria máquina continua valendo.
- Vazio ou `0`: nenhum proxy.

Um valor que não é endereço nem faixa impede a entrada de subir, com a mensagem do que corrigir. Com a entrada aberta à rede e só o `1`, ela sobe, mas avisa no log: sem o endereço do proxy, o bloqueio de tentativas de login conta todos os acessos como vindos dele.

**Assumir uma sessão de outro aparelho:** o botão "assumir" abre o terminal ou o Herdr na tela da máquina onde o Atlas roda, não na do aparelho que você está usando. De longe, escolha "Só copiar" em Configuração › Atlas e cole o comando num terminal ligado por SSH a essa máquina.

**O que ainda não existe:** login único (SSO), segundo fator e assumir a sessão direto no aparelho de onde você acessa.

## Segurança, em uma lista
- A interface não executa nada. Quem age é o atlas-core de cada pacote.
- Os agentes usam as ferramentas nativas do Claude Code na pasta do pacote, sob as regras de permissão do próprio Claude Code (as suas e as da pasta). O que essas regras não liberam vira um cartão na tela.
- Tudo o que o agente faz entra na trilha do pacote, que pode ser exportada.
- Cada pacote tem processos, banco, credenciais e pasta próprios. Isso não é um sandbox: o agente roda com o seu usuário.
- O usuário de administração do Postgres não é superusuário: ele só cria os usuários e os bancos dos pacotes (veja abaixo).
- As ferramentas de infraestrutura do Atlas (comando por SSH e ações do catálogo) passam por um portão próprio: o primeiro acesso a cada alvo numa missão pede autorização, mudança pede sempre e comando destrutivo é negado. O executor de ações começa em modo sombra, em que só registra o que faria.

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

## Instalação manual (avançado)
O `./instalar.sh` é o caminho recomendado. Quem prefere montar à mão, ou está desenvolvendo, encontra em `deploy/DEPLOY.md` como os serviços são gerados e ligados.
