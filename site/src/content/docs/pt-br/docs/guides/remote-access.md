---
title: Acesso de outros aparelhos
description: Pôr um proxy com TLS na frente da entrada para usar o Atlas na rede local, num servidor com domínio ou atrás de um proxy em outra máquina.
sidebar:
  order: 2
---

Por padrão, tudo escuta só em `127.0.0.1`. Para chegar ao Atlas de outro aparelho, ponha um proxy com TLS na frente da entrada. A entrada se recusa a escutar fora da máquina sem uma origem `https`.

## Na rede local

Celular e tablet na mesma rede: deixe a entrada em `127.0.0.1:8780`, ponha o Caddy escutando só no IP da rede com `tls internal` (o aparelho avisa sobre o certificado na primeira vez) e acrescente ao `~/.config/atlas/entrada.env`:

```
ATLAS_ENTRADA_ORIGENS_EXTRAS=https://<ip>:<porta>
ATLAS_ENTRADA_PROXY_CONFIAVEL=1
```

Depois rode `systemctl --user restart atlas-entrada`. A origem principal continua `http://localhost:8780`. Libere no firewall só a faixa da rede. Se você ainda não criou a conta de administrador, crie com `./criar-admin.sh`, na pasta do Atlas: com o proxy ligado, a tela não cria a primeira conta.

## Num servidor com domínio

Deixe a entrada em `127.0.0.1:8780` e ponha o Caddy na frente (`deploy/Caddyfile.exemplo`). Ele obtém o certificado sozinho, só com um registro DNS comum apontando para o servidor. No `entrada.env`:

```
ATLAS_ENTRADA_ORIGEM=https://<seu domínio>
ATLAS_ENTRADA_PROXY_CONFIAVEL=1
```

Depois rode `systemctl --user restart atlas-entrada`. Os pacotes que já estavam no ar aceitam o endereço novo sem reiniciar; reinicie-os (`systemctl --user restart 'atlas-core@*' 'atlas-web@*'`) só para que os avisos e redirecionamentos deles também passem a usar o domínio.

Nesse caso o administrador é definido no servidor, com `./criar-admin.sh`, na pasta do Atlas (ele pergunta o nome e a senha). A tela de primeiro acesso só existe com a entrada fechada na própria máquina, para ninguém chegar antes de você.

## Com o proxy em outra máquina

Um Traefik ou um Caddy de outro servidor, que fala com a entrada pela rede. A entrada precisa escutar também no IP da rede, e então ela só pode acreditar no que vem do proxy. No `entrada.env`:

```
ATLAS_ENTRADA_ORIGEM=https://<o nome que o proxy atende>
ATLAS_ENTRADA_ENDERECO=127.0.0.1,<o IP desta máquina na rede do proxy>
ATLAS_ENTRADA_PROXY_CONFIAVEL=<o endereço de onde o proxy se conecta>
```
O `127.0.0.1` continua na lista porque o próprio Atlas fala com a entrada por ele: o Copiloto, o comando `atlas` nesta máquina e um Caddy local. Prefira essa lista a `0.0.0.0`: com `0.0.0.0`, a entrada também atende numa VPN ou nos contêineres desta máquina. Libere a porta no firewall só para o proxy.

## O que `ATLAS_ENTRADA_PROXY_CONFIAVEL` aceita

Os cabeçalhos `X-Forwarded-For` e `X-Forwarded-Proto` dizem de onde veio o pedido e se ele chegou em `https`. A entrada só acredita neles quando a conexão vem de um proxy desta lista; de qualquer outro endereço, valem o endereço e o protocolo da própria conexão. Do `X-Forwarded-For` vale o último endereço, que é o que o proxy acrescentou.
- `1`: o proxy está nesta máquina (o Caddy dos exemplos acima).
- Endereços ou faixas, separados por vírgula, como `192.0.2.10` ou `192.0.2.0/24`: o proxy de outra máquina. A própria máquina continua valendo.
- Vazio ou `0`: nenhum proxy.

Um valor que não é endereço nem faixa impede a entrada de subir, com a mensagem do que corrigir. Com a entrada aberta à rede e só o `1`, ela sobe, mas avisa no log: sem o endereço do proxy, o bloqueio de tentativas de login conta todos os acessos como vindos dele.

## Assumir uma sessão de outro aparelho

o botão "assumir" abre o terminal ou o Herdr na tela da máquina onde o Atlas roda, não na do aparelho que você está usando. De longe, escolha "Só copiar" em Configuração › Atlas e cole o comando num terminal ligado por SSH a essa máquina.

## O que ainda não existe

login único (SSO), segundo fator e assumir a sessão direto no aparelho de onde você acessa.

Antes de abrir o Atlas à rede, leia o [modelo de segurança](/pt-br/docs/reference/security-model/).
