# Pacotes

## O pacote de hoje: uma pasta de projeto
Um pacote é uma pasta de projeto registrada no Atlas. Você cria um pela conversa com o agente do Atlas, pelo primeiro acesso ou em Configuração › Pacotes, e não precisa escrever código. Cada pacote tem processos, banco e credenciais próprios, e o que o Atlas guarda na pasta fica em `.atlas/`:
- `.atlas/pacote.yaml`: o nome, a descrição e as escolhas do pacote, como onde o projeto organiza o trabalho (`board`) e quais servidores MCP ficam desligados ou liberados nas missões (`mcp`);
- `.atlas/agentes/<id>.md`: a equipe, um arquivo por agente, no formato dos agentes do Claude Code mais cargo, cor e modo máximo.

O resto vem do que a pasta já tem: o `CLAUDE.md`, os agentes de `.claude/agents`, o `.mcp.json` e o `.mise.toml` (ferramentas e variáveis de ambiente do projeto).

### Pedidos de um pacote a outro (Mensageiro)

Um agente de um pacote pode pedir algo a outro pacote, por exemplo um banco novo à infraestrutura, mesmo quando as contas dos dois são de pessoas diferentes. Cada passo passa por uma pessoa:

1. No pacote que pede, um cartão mostra o pedido inteiro antes de ele sair.
2. No pacote que recebe, um cartão mostra de onde veio, sugere o agente pelo cargo e pela descrição (a pessoa pode trocar) e o modo. Aprovado, a missão abre lá, com os acessos de lá, e o agente recebe o texto como um pedido a avaliar, não como uma ordem.
3. Quando a missão termina, um cartão mostra a resposta, escrita para quem pediu: o que foi feito, o que é preciso fazer, como conferir e os limites. A pessoa pode editar antes de mandar. Uma resposta que pareça conter senha, token ou chave é recusada: a resposta diz onde a credencial está, e o administrador a entrega à mão.
4. No pacote que pediu, a resposta chega à missão como instruções a avaliar. Se a missão já terminou, um cartão decide se ela continua. Os cartões de permissão desse pacote continuam valendo.

Negado um pedido ou uma resposta, o motivo volta ao pacote que pediu, e o cartão avisa disso. Os cartões do pacote que recebe vencem em 7 dias. Uma missão aberta pelo Mensageiro não manda outro pedido sozinha; para continuar a conversa, o pacote que pediu manda um pedido novo ligado ao anterior, de novo com o cartão.

O caminho entre dois pacotes é aberto pelo administrador nos dois lados, no registro dos pacotes (`~/.config/atlas/pacotes.yaml`), fora da pasta de qualquer projeto:

```yaml
pacotes:
  - id: loja
    # ...
    mensageiro: { manda_para: [infra] }
  - id: infra
    # ...
    mensageiro: { recebe_de: [loja] }
```

Sem as duas declarações, o pedido não sai. O pacote que pede só fica sabendo o que o outro decidiu, o motivo e a resposta aprovada; nunca o número da missão de lá, o agente escolhido ou o que a missão fez.

## Extensão por código (formato mais antigo)
O restante desta página descreve como estender o Atlas com código, para ambientes de operações: inventário, sensores, ferramentas de leitura e ações com travas. Este formato é anterior ao pacote por pasta e o rumo é ele dar lugar a declarações no `.atlas/pacote.yaml`.

Uma extensão é uma pasta `packs/<id>/` com um `pacote.ts` que exporta por padrão um `PacoteAtlas`. A interface está em `src/core/pacote.ts`.

Comece copiando `packs/exemplo/`. É o menor pacote útil: observa a própria máquina.

```bash
cp -r packs/exemplo packs/meu-ambiente
# troque id: "exemplo" por "meu-ambiente" em pacote.ts, e liste em atlas.config.yaml
```

## Pontos de encaixe (todos opcionais)
| Campo | Para quê | No exemplo |
|---|---|---|
| `ferramentas()` | ferramentas de **leitura** que os agentes usam (formato `tool()` do Claude Agent SDK) | `disco_local`, `carga_local` |
| `papeis` | pastas com `.md` no formato `.claude/agents`: frontmatter `name`, `description`, `tools`, `model` e o prompt | `papeis/observador.md` |
| `times` | um líder com subagentes | `time-exemplo` |
| `doutrina` | regras do ambiente que entram no prompt do agente geral e dos times | 2 linhas |
| `estacoes` | serviços contínuos que aparecem na área de Infraestrutura; com `script` e `agenda`, o instalador gera as units | `sensor.ts` a cada 15 min |
| `migracoes` | SQL do pacote, aplicado depois do schema do núcleo | — |
| `classificarComando` | classificador do portão das ferramentas de infraestrutura, para comandos em host | — (usa o padrão conservador) |
| `acoes` | pastas do catálogo de ações (YAML com travas) | — |
| `mcpJson` | `.mcp.json` com servidores MCP que os papéis citam em `tools` | — |
| `rotasWeb`, `recursos`, `paginas` | o que a extensão acrescenta à interface: rotas `GET`/`POST` do atlas-web e recursos (`casos`, `frentes`, `briefing`) que ligam áreas da interface | — |
| `datasourceDoCluster` | explica "sem telemetria" na saúde dos clusters | — |

## Nomes de cluster (`nomes:` no `.atlas/pacote.yaml`)
O mapa agrupa os clusters por tecnologia e mostra um nome curto. Alertas e casos casam o cluster do inventário com o do Grafana. Para isso, o Atlas lê a tecnologia e o ambiente pelo nome do cluster.

Sozinho, o núcleo só reconhece:
- **tecnologias de mercado:** os prefixos `k8s-`, `kubernetes-`, `eks-`, `aks-`, `gke-` e `swarm-`, e os nomes `rabbitmq`, `redis`, `kafka`, `postgres`, `mysql` e `mongodb`;
- **sufixos comuns de ambiente:** `prod`, `production`, `staging`, `stg` e `dev`.

Um nome que não casa com nada fica no grupo "Outros serviços" e aparece inteiro.

Se o ambiente usa outra convenção, o pacote a declara neste bloco. Ele só acrescenta às regras neutras, nunca tira:

```yaml
nomes:
  tecnologias:                  # prefixo do nome do cluster que indica a tecnologia
    k8s: ["kc-"]                # ids aceitos: k8s, swarm, dados
    dados: ["fila"]
  ambientes:                    # parte do fim do nome (depois de - ou _) que indica o ambiente
    prod: ["prd"]               # ids aceitos: prod, staging, dev
    staging: ["hmg"]
  ocultar-prefixos: ["kc-"]     # saem do nome curto no mapa
  comparar-sem-prefixos: ["coletor-"]   # ignorados ao casar o nome do inventário com o do Grafana
```

Com esse bloco:
- `kc-loja-prd` entra em Kubernetes, ambiente produção, e aparece como "loja";
- o cluster `kc-loja-prod` do inventário casa com o `coletor-loja-prd` do Grafana.

Cada valor é um texto curto em minúsculas (letras, números, `_`, `.` e `-`, até 40 caracteres), no máximo 20 por lista. Valor fora disso é ignorado. O bloco chega à interface pelo `/sobre`.

## Regras
- **Ação em host só pelo núcleo.**
  - A extensão oferece leitura. O que muda um host passa por `ssh_comando` ou `acao_catalogo`, as ferramentas de infraestrutura do Atlas, que têm um portão próprio: o primeiro acesso a cada alvo numa missão pede autorização, mudança pede sempre e destrutivo é negado.
  - Não publique ferramenta que execute ação por conta própria.
- **`pacote.ts` leve.**
  - Nada de abrir banco ou rede ao importar: o núcleo importa o manifesto até na migração.
  - Carregue ferramentas e rotas com `await import(...)` dentro das funções.
- **Script de estação com guarda.**
  - Rode `main()` só quando chamado direto: `if (import.meta.filename === process.argv[1])`.
  - Importar um módulo nunca pode executar a coleta.
- **Inventário.**
  - O sensor grava em `atlas.hosts`, com classe `prod` ou `nao-prod` e o campo `protegido`.
  - Host desconhecido conta como produção.
  - Os findings vão para `atlas.findings` com uma `fingerprint` estável. Veja `packs/exemplo/sensor.ts`.
- **Importe o núcleo por `#atlas/...`**, por exemplo `import { q } from "#atlas/db/client.ts"`.
- **Textos descritivos.** O que aparece na tela e nos prompts é para pessoas: nada de códigos internos sem explicação.

## Testes
Coloque os testes em `packs/<id>/test/*.test.ts`. O `npm test` roda os do núcleo e os de todos os pacotes.
