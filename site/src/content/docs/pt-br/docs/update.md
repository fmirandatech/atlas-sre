---
title: Atualizar
description: Como atualizar uma instalação do Atlas sem perder contas, missões, pacotes nem configurações.
sidebar:
  order: 3
---

Na pasta do Atlas:
```bash
git pull
./instalar.sh
```

O instalador atualiza as dependências, a interface, os serviços e o banco de cada pacote ligado, e reinicia tudo com o código novo. As suas contas, missões, pacotes e configurações ficam como estão. Se houver missão em andamento, ele para antes e avisa, para não interromper o agente.

## Ajustes nos serviços
Os arquivos dos serviços em `~/.config/systemd/user/atlas-*` são do instalador: quando um muda, a versão anterior fica ao lado, com `.antes` no nome. Para ajustar um serviço sem perder o ajuste na próxima atualização, use:

```bash
systemctl --user edit <serviço>
```

## Instalar numa pasta nova
Se você instalar numa pasta nova no lugar da antiga, copie antes o `atlas.config.yaml` e o `config.env` da pasta antiga para a nova: as escolhas desta instalação ficam neles.

## Administrador do Postgres de instalações antigas
Numa instalação de antes, em que o `atlas_admin` era superusuário, rodar o `./instalar.sh` de novo tira esse poder dele. Os detalhes estão no [modelo de segurança](/pt-br/docs/reference/security-model/#administrador-do-postgres-sem-superusuário).
