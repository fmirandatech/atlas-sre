---
title: Criar um tema
description: Do tema de exemplo ao seu tema salvo, com prévia na tela, herança de um tema embutido e o que fazer quando um tema é recusado.
sidebar:
  order: 3
---

Um tema é **só declarativo**: um arquivo `tema.yaml` com valores conferidos contra listas fechadas. Ele não carrega CSS, script, imagem nem endereço, e não muda o que o Atlas faz: só como ele aparece. Cada campo está descrito em [O arquivo tema.yaml](/pt-br/docs/reference/theme-file/).

## Onde fica o seu tema
Cada tema é uma pasta dentro de `~/.config/atlas/temas/`, com um arquivo `tema.yaml`:

```
~/.config/atlas/temas/
  aurora/
    tema.yaml
```

- O nome da pasta é o `id` do tema, e o `id` dentro do arquivo precisa ser **igual** ao nome da pasta.
- O `id` usa só letras minúsculas, números e hífen (até 40 caracteres), e não pode ser o de um tema embutido (`padrao`, `console`).
- Para testar em outra pasta, aponte `ATLAS_TEMAS_DIR` para ela antes de subir o atlas-web.

O jeito mais rápido de começar é copiar o [exemplo completo](https://github.com/fmirandatech/atlas-sre/blob/main/docs/exemplos/tema-exemplo/tema.yaml), de dentro da pasta do Atlas:

```
mkdir -p ~/.config/atlas/temas
cp -r docs/exemplos/tema-exemplo ~/.config/atlas/temas/aurora
```

Depois, troque `id: tema-exemplo` por `id: aurora` no `tema.yaml`.

## Herança
Você não precisa declarar tudo. Com `base: console`, por exemplo, o tema começa igual ao Console de bordo e só muda o que você escrever:

```yaml
id: console-verde
nome: Console verde
formato: 1
base: console
cores:
  acento: "#4fd1a5"
```

Sem `base`, o que faltar vem do `padrao`. O vocabulário também herda: as frases da base continuam valendo, e as suas passam por cima.

## Como testar
1. Salve o `tema.yaml` na pasta do tema.
2. Abra a Configuração, aba Atlas, seção Aparência (ou recarregue a página, se ela já estava aberta).
3. O seu tema aparece com o selo "seu". Clique no cartão: a tela inteira muda na hora, como prévia.
4. Gostou? Clique em **salvar**. Atrás da entrada única, o tema fica na sua conta e vale em todos os pacotes. No acesso direto pela porta, fica guardado só neste navegador.
5. Para voltar ao tema de antes sem salvar, use **desfazer a prévia** (sair da aba também desfaz). A prévia só vale na tela: se você fechar a página sem salvar, ela não fica guardada.
6. Editou o `tema.yaml` do tema que está em uso? Recarregue a página: a tela pega a versão nova do arquivo.

Para conferir pelo terminal, a lista que a tela usa sai de `GET /api/temas` do atlas-web, com cada tema aceito ou recusado e o motivo.

## Tema recusado
Um tema com qualquer problema é **recusado inteiro**: ele não é aplicado e não aparece para escolha. Na seção Aparência, ele aparece na lista "Temas que não puderam ser usados", com o lugar e o motivo, por exemplo:

- `Em cores.acento: cor só em #rgb, #rrggbb ou #rrggbbaa.`
- `Em id: precisa ser igual ao nome da pasta (aurora).`
- `Em css: chave desconhecida.`
- `O arquivo: grande demais (limite de 64 KiB).`

Corrija o `tema.yaml` e recarregue a página. Um tema ruim nunca derruba a tela nem a lista: os outros temas continuam disponíveis.

:::caution[TODO: captura de tela]
Falta a seção **Configuração › Atlas › Aparência**, com um tema próprio marcado "seu", a prévia ligada e a lista "Temas que não puderam ser usados" com um exemplo de motivo (VM de teste, dados inventados).
:::
