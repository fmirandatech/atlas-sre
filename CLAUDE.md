# Atlas SRE

Uma ponte de comando para agentes de IA: o engenheiro é o líder técnico de uma equipe de agentes. Ele despacha missões, responde aos pedidos de permissão e tem uma trilha de tudo o que foi feito. Núcleo em TypeScript (Node, sem etapa de build), Postgres, e a interface em React com Vite. O motor das missões é o Claude Agent SDK.

Idioma do projeto, em duas regras:
- **Oficialmente bilíngue, en-US e pt-BR:** a documentação, o site, os vídeos e a comunicação pública. Vale mesmo quando quem pede escreve em pt-BR.
- **A interface e as mensagens do sistema passam a ser bilíngues:** até o i18n existir, o texto de tela entra em pt-BR pelo catálogo de vocabulário (veja "Textos").
- **Só em inglês:** commits, pull requests, issues, revisões de código, comentários no código e texto técnico. Uma issue ou PR em português é aceita quando o título começa com `[pt-BR]`.
- Os identificadores que já estão em pt-BR (como `src/entrada` e `pacotes`) ficam. Os comentários de código existentes em pt-BR passam para o inglês quando aquele trecho for mexido.
- Este `CLAUDE.md` continua em pt-BR por enquanto.

## Onde está cada coisa
- `src/entrada`: o endereço único, com login e contas; repassa cada pedido ao pacote certo.
- `src/core`: o atlas-core de cada pacote: missões, cartões de permissão, equipe, trilha.
- `src/dashboard`: o atlas-web de cada pacote: serve a interface e as leituras.
- `src/mcp`: o servidor MCP do Atlas, com as ferramentas que os agentes recebem do próprio Atlas.
- `src/atualizar`: o atualizador, que troca a versão do Atlas quando uma pessoa pede, com backup e volta automática.
- `src/temas` e `ui/src/temas`: a conferência e os temas embutidos.
- `ui/`: a interface.
- `catalogo/agentes`: os agentes prontos.
- `deploy/`: as units do systemd e os exemplos de configuração.
- `docs/`: os guias (`INSTALAR.md`, `PACOTES.md`, `TEMAS.md`).

## Testes e construção
- `npm ci`
- `ATLAS_PACOTES= npm test`: os testes do núcleo, sem pacote de ambiente carregado.
- `npm run ui:build`: monta a interface em `ui/dist`.

Os dois precisam passar antes de qualquer pull request. A lógica fica em funções puras, testadas sem banco, rede ou modelo; a parte que toca o mundo de fora fica fina. Mudança de comportamento vem com teste, e correção de bug vem com um teste que falha sem ela. Alguns testes leem a documentação e os arquivos de tema.

## Invariantes
1. **A interface não executa nada.** Só o atlas-core age.
2. **O agente trabalha com as ferramentas nativas do harness, sob as permissões do harness.** O que o harness perguntaria vira um cartão na tela, e a resposta é sempre de uma pessoa. O Atlas não cria um caminho que responda por ela.
3. **Tudo o que o agente faz por uma ferramenta entra na trilha.** Nada passa por fora.
4. **As ferramentas de infraestrutura do próprio Atlas** (comando por SSH e ações do catálogo) passam pelo portão: o primeiro acesso a cada alvo, em cada missão, pede autorização; mudança pede sempre; destrutivo é negado; alvo protegido não aceita mudança; alvo fora do inventário conta como produção. O executor de ações começa em modo sombra.
5. **Nada escuta fora de `127.0.0.1` por padrão.** A entrada só aceita outro endereço com uma origem `https` configurada.
6. **Segredos nunca no git nem em log.** O Atlas não lê, não guarda e não repassa token de assinatura de CLI de IA.
7. **Isolamento de pacote é inegociável.** Uma missão do pacote X só enxerga o contexto de X: processos, banco, credenciais e pasta próprios.
8. **Pacotes e temas só restringem ou descrevem.** Um tema muda como o Atlas aparece, nunca o que ele faz. O rumo é o pacote ser só declarativo.
9. **Marca.** Nada de nomes, logotipos ou interfaces registrados de terceiros, além de citar pelo nome as ferramentas com que o Atlas integra.

Uma mudança que toque uma destas regras precisa ser discutida numa issue antes.

## Textos
- Sempre descritivos: nada de código interno sem explicação, e sempre claro o que é sugestão e o que foi feito.
- O texto da tela passa pelo catálogo de vocabulário (`ui/src/vocabulario.ts`), por chave, para os temas poderem trocar os nomes. Um teste barra termo de tema escrito direto numa tela.

## O que nunca entra no repositório
- dados de ambiente real: nomes de máquina, endereços, domínios, chaves de chamado, nomes de pessoas ou de organizações;
- segredos de qualquer tipo;
- configuração local: `config.env`, `atlas.config.yaml`, `secrets.env`.

Exceção única: o endereço público do próprio projeto, `atlas.postbridges.io`, e o e-mail de contato `atlas@postbridges.io` podem aparecer (site, docs, README, SECURITY), assim como o link público da comunidade do projeto, `https://latente.aivertice.ai/`. Qualquer outro domínio, inclusive os do lab e outros subdomínios de `postbridges.io`, continua proibido.

Exemplos e testes usam dados inventados e endereços de documentação (`192.0.2.x`, `exemplo`).

## Commits
`type(area): what changed`, em inglês, como `fix(temas): ...` ou `feat(ui): ...`.
