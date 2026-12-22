---
title: Tema
description: Um tema muda como o Atlas aparece e os nomes que ele usa na tela, nunca o que ele faz.
sidebar:
  order: 6
---

Um **tema** muda a cara do Atlas e os nomes que ele usa: cores, fontes, formas, movimento, o som de início, o conjunto de ícones e os nomes das áreas (por exemplo, "Central" ou "Ponte").

![A mesma tela lado a lado no tema Atlas e no Console de bordo](@assets/temas.png)

## Os temas embutidos
- **Atlas** (`padrao`): sóbrio e escuro, com o espaço como um toque sutil.
- **Console de bordo** (`console`): moldura em L, rótulos em maiúsculas e vocabulário de bordo, em que a tela inicial é a "Ponte" e a equipe é a "Tripulação".

## Só declarativo
O seu tema é um único `tema.yaml` em `~/.config/atlas/temas/<id>/`. Os valores são conferidos contra listas fechadas, sem CSS, script, imagem nem endereço. Um tema muda como o Atlas aparece, e não o que ele faz. Um tema com qualquer problema é recusado inteiro, e os outros continuam disponíveis.

## Escolher um tema
Em Configuração › Atlas › Aparência, com prévia na hora. Atrás da entrada única, a escolha fica na sua conta e vale em todos os pacotes.

![A seção Aparência com a prévia do tema Console de bordo, antes de salvar](@assets/aparencia.png)

## Movimento
O Atlas respeita o "reduzir movimento" do sistema, e cada pessoa também pode desligar o movimento na seção Aparência.

## Para ir além
- [Criar um tema](/pt-br/docs/guides/create-a-theme/): do exemplo ao tema salvo.
- [O arquivo tema.yaml](/pt-br/docs/reference/theme-file/): cada campo e cada limite.
