# Contribuindo com o Atlas

[English](CONTRIBUTING.md) | Português

Obrigado por querer ajudar. Relatos de bug, ideias, temas, agentes para o catálogo, documentação e código são todos bem-vindos.

## Idioma

O Atlas é oficialmente bilíngue, **en-US e pt-BR**.

- **Bilíngue:** a interface, as mensagens do sistema, a documentação, o site, os vídeos e a comunicação pública. Vale mesmo que você escreva em português. O texto da documentação e do site sai nos dois idiomas. A interface e as mensagens do sistema estão a caminho disso: até a interface ter i18n, o texto de tela entra em pt-BR pelo catálogo de vocabulário.
- **Só em inglês:** commits, pull requests, issues, revisões de código, comentários no código e texto técnico.
- **Português é aceito** numa issue ou pull request quando o título começa com `[pt-BR]`. Quem mantém pode responder em inglês ou ajudar na tradução.
- Os identificadores que já estão em pt-BR (por exemplo `src/entrada` e `pacotes`) ficam como estão. Os comentários de código existentes em pt-BR passam para o inglês quando você mexer naquele trecho.

## Contribuições com apoio de IA

São bem-vindas, com declaração do uso e com você entendendo o que envia. Leia a [política de contribuição com IA](AI_POLICY.pt-BR.md).

## Rodando

Você precisa do Node 22.18 ou mais novo (o instalador usa o Node 24). O Node executa os fontes em TypeScript direto, então o backend não tem etapa de build.

```bash
npm ci
ATLAS_PACOTES= npm test     # testes do núcleo, sem pacote de ambiente carregado
npm run ui:build            # monta a interface em ui/dist
```

Os dois precisam passar antes de um pull request. Para testar a mudança numa instalação de verdade, use uma máquina ou VM Linux com systemd e rode `./instalar.sh` a partir do seu clone. Veja [docs/INSTALAR.md](docs/INSTALAR.md).

Nunca faça commit de `config.env`, `atlas.config.yaml`, `secrets.env` ou de qualquer arquivo com credencial. Eles estão no `.gitignore` por isso.

## Testes

- Os testes ficam em `test/*.test.ts` e rodam com o executor de testes nativo do Node.
- A maior parte da lógica fica em funções puras, para testar sem banco, rede ou modelo. Ponha a decisão numa função pura, teste, e deixe fina a parte que toca o mundo de fora.
- Mudança de comportamento vem com teste. Correção de bug vem com um teste que falha sem ela.
- Alguns testes leem a documentação e os arquivos de tema. Se você mudar um guia, rode os testes.
- Todo pull request roda o CI: testes do núcleo, testes de banco num Postgres temporário, build da interface e do site, mensagens dos commits e busca de segredos. Para quem é de fora do projeto, um mantenedor aprova cada execução antes.

## O que o projeto defende

São as regras contra as quais uma mudança é revisada. Uma mudança que toque uma delas precisa ser discutida antes numa issue.

1. **A interface não executa nada.** Só o `atlas-core` age.
2. **O agente trabalha com as ferramentas nativas do harness, sob as permissões do harness.** O que o harness perguntaria vira um cartão na tela, e a resposta é sempre de uma pessoa. O Atlas não cria um caminho que responda por ela.
3. **Tudo o que o agente faz por uma ferramenta entra na trilha.**
4. **As ferramentas de infraestrutura do próprio Atlas** (comando por SSH e ações do catálogo) passam pelo portão: o primeiro acesso a cada alvo pede autorização, mudança pede sempre, destrutivo é negado.
5. **Nada escuta fora de `127.0.0.1`** por padrão.
6. **Segredos nunca no git nem em log.** O Atlas não lê, não guarda e não repassa token de assinatura de CLI de IA.
7. **Isolamento de pacote é inegociável.** Uma missão de um pacote só enxerga o contexto dele.
8. **Pacotes e temas só restringem ou descrevem.** Um tema muda como o Atlas aparece, nunca o que ele faz.
9. **Nada de marcas de terceiros.** Sem nomes, logotipos ou interfaces registrados de outros, além de citar pelo nome as ferramentas com que o Atlas integra.

Além disso: o texto mostrado a uma pessoa se explica sozinho, sem código interno sem explicação, e sempre deixa claro o que é sugestão e o que foi feito.

## O que nunca entra no repositório

Dados de ambiente real (nomes de máquina, endereços, domínios, chaves de chamado, nomes de pessoas ou de organizações), segredos de qualquer tipo e configuração local. Exemplos e testes usam dados inventados e endereços de documentação (`192.0.2.x`, `exemplo`).

## Estilo

- TypeScript, módulos ES, sem transpilação no backend.
- Poucas dependências. Uma dependência nova precisa de justificativa no pull request.
- O texto da interface passa pelo catálogo de vocabulário (`ui/src/vocabulario.ts`), por chave, para os temas poderem trocar os nomes (e, quando houver i18n, para o texto existir nos dois idiomas). Um teste barra termo de tema escrito direto numa tela.
- As mensagens de commit são em inglês e seguem `type(area): what changed`, por exemplo `fix(temas): ...` ou `feat(ui): ...`.

## Propondo uma mudança

1. Para qualquer coisa maior que um conserto pequeno, abra antes uma issue descrevendo o problema. Isso evita construir algo que não será aceito.
2. Faça um fork, crie uma branch e mantenha o pull request focado numa coisa só.
3. Rode os testes e o build da interface antes de abrir.
4. Preencha o modelo de pull request: o que mudou, por quê e como foi testado. Capturas de tela ajudam em tudo que for visual.

### Primeiras contribuições (good first issue)

Chegou agora? Procure as issues com o rótulo [`good first issue`](https://github.com/fmirandatech/atlas-sre/labels/good%20first%20issue): pequenas, bem descritas, com uma indicação de onde começar. Tarefas maiores que aceitam ajuda de fora levam `help wanted`.

1. Comente na issue dizendo que vai pegá-la, para duas pessoas não fazerem o mesmo trabalho. Se ninguém tiver notícia sua por umas duas semanas, ela volta para o conjunto.
2. Tire dúvidas ali mesmo, na issue.
3. Abra um pull request em rascunho cedo, se quiser retorno pelo caminho.

### Temas e agentes

- Um tema embutido novo ou uma mudança no formato de tema: leia antes o [docs/TEMAS.md](docs/TEMAS.md). Temas que você faz para si não precisam de pull request; ficam em `~/.config/atlas/temas/`.
- Um agente novo para o catálogo é um arquivo Markdown em `catalogo/agentes/`. Veja os existentes para os campos do cabeçalho.

## Onde pedir ajuda

- **Dúvidas e "como faço":** GitHub Discussions, não issues.
- **Conversar com outros usuários:** a comunidade [Latente](https://latente.aivertice.ai/).
- **Um bug ou uma ideia:** abra uma issue com o modelo correspondente.
- **Uma vulnerabilidade:** não abra issue pública. Siga o [SECURITY.md](SECURITY.md).

## Como as decisões são tomadas

Veja [GOVERNANCE.pt-BR.md](GOVERNANCE.pt-BR.md) e [MAINTAINERS.md](MAINTAINERS.md).

## Conduta

Ao participar, você concorda em seguir o [Código de Conduta](CODE_OF_CONDUCT.md).
