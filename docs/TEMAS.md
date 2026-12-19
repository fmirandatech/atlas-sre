# Temas

Um tema muda a cara do Atlas: cores, fontes, formas, o movimento, o som de início, o conjunto de ícones e os nomes que aparecem na tela (por exemplo, "Central" ou "Ponte"). Um tema é **só declarativo**: um arquivo `tema.yaml` com valores conferidos contra listas fechadas. Ele não carrega CSS, script, imagem nem endereço, e não muda o que o Atlas faz: só como ele aparece.

O Atlas traz dois temas embutidos:
- **`padrao`** (Atlas): o tema principal;
- **`console`** (Console de bordo): o visual de console de nave, com a moldura em L e o vocabulário de bordo.

Você pode criar os seus.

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

O jeito mais rápido de começar é copiar o exemplo completo:

```
mkdir -p ~/.config/atlas/temas
cp -r docs/exemplos/tema-exemplo ~/.config/atlas/temas/aurora
```

Depois, troque `id: tema-exemplo` por `id: aurora` no `tema.yaml`.

## O arquivo `tema.yaml`, campo a campo

| Campo | Obrigatório | O que é |
|---|---|---|
| `id` | sim | igual ao nome da pasta |
| `nome` | sim | o nome no seletor (até 40 caracteres) |
| `descricao` | não | uma frase sobre o tema (até 200) |
| `autor` | não | quem fez (até 60) |
| `formato` | sim | sempre `1` |
| `base` | não | o tema embutido de onde vem o que você não declarar (`padrao` ou `console`); sem `base`, herda do `padrao` |
| `cores` | não | as cores, abaixo |
| `fontes` | não | `rotulo` e `dado`, abaixo |
| `formas` | não | moldura, raio, transição, relógio e caixa dos rótulos |
| `movimento` | não | fundo, intensidade e entrada dos painéis |
| `som` | não | `de-inicio` |
| `icones` | não | o conjunto de ícones |
| `vocabulario` | não | as frases da tela que o tema troca |

Textos (`nome`, `descricao`, `autor` e as frases do vocabulário) são texto puro: sem quebra de linha, sem `<` e sem `>`, sem caracteres de controle, sem caracteres invisíveis (os de largura zero e o BOM) e sem as marcas que invertem a direção do texto.

Qualquer chave que não esteja nesta página recusa o tema (o Atlas avisa qual).

### Cores
Toda cor é escrita em hexadecimal, entre aspas: `"#rgb"`, `"#rrggbb"` ou `"#rrggbbaa"`. Nada de nome de cor, `rgb()`, `url()` ou qualquer outro valor de CSS.

| Chave | Onde aparece |
|---|---|
| `fundo` | o fundo da tela |
| `painel` | o fundo dos painéis |
| `painel-2` | o fundo de dentro dos painéis (linhas, blocos) |
| `linha` | bordas e divisórias |
| `texto` | o texto principal |
| `texto-fraco` | o texto de apoio |
| `acento` | a cor de destaque (botões, aba escolhida, títulos) |
| `missao` | missões e equipe |
| `saude` | saúde da infraestrutura |
| `alerta` | alertas e erros |
| `comunicacao` | comunicações, registro e trilha |
| `ok` | tudo certo |
| `aguardo` | esperando alguém |
| `producao` | marca de produção |
| `nao-producao` | marca de fora de produção |
| `sobre-cor` | texto escrito sobre um fundo colorido (botão com a cor de acento) |
| `campo` | o fundo dos campos de formulário |
| `sombra` | sombras e véus |
| `brilho` | brilhos e realces claros |
| `informacao` | avisos de informação |
| `agente-1` a `agente-8` | as cores dos brasões dos agentes que não têm cor própria |

O Atlas confere o contraste do `texto` com o `fundo` e com o `painel`. Abaixo de 4,5:1 (o nível AA) o tema é aceito, mas o seletor mostra um aviso.

### Fontes
`rotulo` é a fonte dos rótulos e do texto corrido; `dado` é a dos números, horários e nomes técnicos. Os valores aceitos:

| Valor | Fonte |
|---|---|
| `manrope` | Manrope (vem com o Atlas) |
| `saira-condensed` | Saira Condensed (vem com o Atlas) |
| `jetbrains-mono` | JetBrains Mono (vem com o Atlas) |
| `sistema` | a fonte sem serifa do sistema |
| `sistema-mono` | a fonte monoespaçada do sistema |

### Formas

| Chave | Valores |
|---|---|
| `moldura` | `reta` ou `cotovelo` (a moldura em L do console) |
| `raio` | o arredondamento dos cantos, de 0 a 24 (em pixels) |
| `transicao` | `nenhuma`, `suave` ou `varredura` (entre as áreas) |
| `relogio` | `comum` (a data do calendário) ou `bordo` (ano e dia do ano, como num diário de bordo) |
| `caixa-rotulos` | `normal` ou `alta` (rótulos em maiúsculas) |

### Movimento e som

| Chave | Valores |
|---|---|
| `movimento.fundo` | `nenhum`, `estrelas` ou `nebulosa` |
| `movimento.intensidade` | de 0 a 1 |
| `movimento.entrada-paineis` | `true` ou `false` (os painéis entram em sequência) |
| `som.de-inicio` | `ligado` ou `desligado` (a pessoa ainda liga e desliga na tela) |
| `icones` | `linha` ou `console` |

Com "reduzir movimento" ligado no sistema, nada anima, qualquer que seja o tema. Cada pessoa também pode desligar o movimento no interruptor da seção Aparência; essa escolha fica no navegador e vence o tema.

### Vocabulário
Troca frases da tela por chave. Cada chave tem partes em minúsculas separadas por ponto (por exemplo, `estacao.ponte`), e o valor é a frase inteira. Se a frase original tem uma variável entre chaves, como `{n}`, mantenha a variável na sua frase. A lista de chaves e as frases de origem estão em `ui/src/vocabulario.ts`. Uma chave que o Atlas não conhece não recusa o tema, mas aparece como aviso, porque não muda nada na tela.

```yaml
vocabulario:
  estacao.ponte: Painel
  estacao.frota: Servidores
  casca.subtitulo: copiloto de operações
```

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

## Limites
- O `tema.yaml` pode ter até 64 KiB.
- O Atlas lê até 40 temas da pasta; os que passarem disso aparecem como recusados.
- O vocabulário aceita até 400 chaves, com até 160 caracteres por frase.
- O Atlas não segue atalhos (links simbólicos): nem a pasta do tema nem o `tema.yaml` podem ser atalhos.
- O YAML não pode usar âncoras e aliases (`&` e `*`), nem repetir uma chave.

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

## Tema padrão da instalação
Quem não escolheu tema vê o padrão da instalação. Ele é definido pela chave `tema:` no `atlas.config.yaml`:

```yaml
tema: padrao
```

Qual arquivo vale, na mesma regra da escolha do terminal:
- se a instalação usa `ATLAS_CONFIG` (o `atlas.config.yaml` fora do repositório) e ele tem `tema:`, vale ele;
- senão, vale o `atlas.config.yaml` geral, o da raiz do Atlas;
- nos pacotes atrás da entrada única, que têm cada um o seu arquivo, vale só o geral: o tema padrão não muda de um pacote para outro.

Vale qualquer tema aceito, embutido ou seu. Um valor que não é um id, que não existe ou que é de um tema recusado cai no tema inicial (`padrao`), com um aviso no log (uma vez só). As páginas de login e de boas-vindas da entrada também usam as cores, a fonte e as frases do padrão da instalação. Mudar o arquivo vale na próxima abertura da página, sem reiniciar.

A ordem de quem decide o tema é: a escolha da conta (atrás da entrada única), depois o padrão da instalação, depois o tema inicial. Sem a entrada, a escolha deste navegador vem no lugar da escolha da conta.
