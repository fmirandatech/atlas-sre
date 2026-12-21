# Política de contribuição com IA

[English](AI_POLICY.md) | Português

O Atlas é uma ferramenta para trabalhar com agentes de IA, e também é construído com a ajuda deles. Contribuições feitas com apoio de IA são bem-vindas. O que importa é que uma pessoa responda por cada mudança. A revisão é o recurso escasso, e estas regras protegem o tempo de quem mantém.

## As regras

1. **Declare o uso de IA.** No pull request (há uma caixa para isso), diga qual ferramenta usou e mais ou menos quanto ela fez: uma sugestão, um rascunho que você reescreveu ou a maior parte da mudança. Vale também para issues e comentários em boa parte gerados.
2. **Entenda cada linha.** Você precisa conseguir explicar o que a mudança faz, por quê e como ela se encaixa no resto do Atlas, sem perguntar à IA. Se quem revisa perguntar e você não souber responder, o pull request pode ser fechado.
3. **Rode as verificações você mesmo.** Rode `ATLAS_PACOTES= npm test` e `npm run ui:build` na sua máquina e diga o que testou. Não cole a afirmação de uma IA de que os testes passam.
4. **Leia e enxugue o texto gerado.** Issues, descrições e comentários escritos por uma IA precisam ser revisados e editados por você: curtos, corretos e sobre este projeto.
5. **Respeite os invariantes.** A IA não tem exceção às regras do [CONTRIBUTING.pt-BR.md](CONTRIBUTING.pt-BR.md). Nada de segredo, dado de ambiente real ou marca de terceiros no que ela produzir.
6. **Abra uma issue antes de qualquer coisa grande.** Um pull request grande, gerado por IA, que ninguém pediu e sem issue prévia pode ser fechado sem revisão detalhada. Abrir a issue antes evita isso.

## Por quê

Uma mudança convincente é barata de gerar e cara de revisar. As regras não são contra a IA. Elas evitam que o custo de uma contribuição recaia todo sobre quem revisa.

## Consequências

Contribuições que ignoram claramente estas regras podem ser fechadas. Casos repetidos podem levar a banimento, nos termos do [Código de Conduta](CODE_OF_CONDUCT.md). Quem mantém pode usar IA a seu critério, com os mesmos padrões.
