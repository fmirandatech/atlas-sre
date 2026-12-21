---
title: Onde fica cada coisa
description: Os arquivos de configuração, as credenciais, os serviços do systemd e os comandos para ver os registros.
sidebar:
  order: 2
---


## Arquivos

| Caminho | O que é |
|---|---|
| `~/.config/atlas/pacotes.yaml` | o registro dos pacotes: pasta, banco e portas de cada um |
| `~/.config/atlas/entrada.env` | a configuração da entrada única (origem, endereço) |
| `~/.config/atlas/secrets-admin.env` | a credencial de administração do Postgres, usada só pelo provisionador de pacotes |
| `~/.config/atlas/secrets-<id>.env` | a credencial do banco de cada pacote |
| `~/.config/atlas/secrets.env` | a chave da API, se você colou uma |
| `~/.config/atlas/temas/` | os seus temas ([Criar um tema](/pt-br/docs/guides/create-a-theme/)) |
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


## Instalação manual
O `./instalar.sh` é o caminho recomendado. Quem prefere montar à mão, ou está desenvolvendo, encontra em `deploy/DEPLOY.md`, no repositório, como os serviços são gerados e ligados.
