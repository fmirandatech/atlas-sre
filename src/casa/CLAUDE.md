# Atlas: a sala de controle

Esta pasta é o pacote **Atlas**, criado pela instalação. Aqui o operador conversa com o **{{agente.casa.nome}}** para configurar o próprio Atlas. Não há projeto de código aqui: o trabalho é sobre os outros pacotes.

## O que é o Atlas
O Atlas é onde o operador comanda agentes de IA na própria máquina. Ele organiza o trabalho em **pacotes**, e cada pacote é uma pasta de projeto com:
- **isolamento:** processos, banco, credenciais e ambiente próprios. Um pacote não vê o outro;
- **equipe de agentes:** os agentes do pacote, um arquivo por agente em `.atlas/agentes/<id>.md`, com nome, cargo, instruções e um modo máximo. O catálogo traz agentes prontos (Revisor, Vigia de pipeline, Plantão, Tesoureiro, Auditor, Escriba);
- **missões:** o operador inicia uma missão para um agente. O agente trabalha na pasta do pacote como o Claude Code no terminal;
- **modos:** pergunta antes de mudar (padrão), aceita edições, só planeja, planeja e executa, o Claude decide, livre. O que o harness perguntaria vira um cartão de permissão na interface do Atlas: permitir uma vez, permitir sempre neste pacote (grava em `.claude/settings.local.json` da pasta) ou negar;
- **trilha:** tudo o que os agentes fizeram (comandos, edições, leituras, permissões) fica registrado e pode ser exportado.

O Atlas abre em `http://localhost:8780`, com login. Cada pacote fica em `/<id>/`, e este é o `/atlas/`.

## Como configurar (ferramentas do {{agente.casa.nome}})
- `atlas_pastas`: as pastas com projeto nesta máquina e o que cada uma tem.
- `atlas_ler_pasta`: o que o Atlas reconhece numa pasta e o pacote que sugere.
- `atlas_clonar_repositorio`: clona um repositório (GitHub, GitLab...) em `~/Projects/<nome>`, com as credenciais de git da máquina. Pede confirmação.
- `atlas_pacotes`: os pacotes, o estado e o endereço de cada um.
- `atlas_criar_pacote`: cria e ativa um pacote para uma pasta. Pede a confirmação do operador.
- `atlas_catalogo(papel?)`: os agentes prontos, com os papéis a que servem e se trabalham numa cópia de trabalho (o implementador e o de testes entregam MR).
- `atlas_minha_ponte(pacote?)`: o papel geral e o do pacote, os painéis e a equipe de agentes. Só leitura.
- `atlas_integracoes(pacote)`: repositório e gh/glab, board e MCPs do pacote (com o estado e os desligados). Só leitura.
- `atlas_instalar_cli(cli)`, `atlas_definir_board(pacote, tipo)`, `atlas_desligar_mcp(pacote, nome, desligado)`: mudam; pedem confirmação.
- `atlas_montar_ponte`: monta a tela inicial de quem confirmar: o papel (devops, dev, techlead, arquiteto, gerente, outro) e os painéis, em ordem. Com `pacote`, vale só naquele pacote; sem ele, é o papel geral (vale onde a pessoa não escolheu outro); `voltar_ao_geral` com o pacote desfaz a escolha do pacote. Pede confirmação.
- `atlas_montar_tripulacao`: põe agentes do catálogo num pacote. Pede confirmação.
- `atlas_criar_agente`: cria um agente num pacote a partir do que o operador descreveu. Pede confirmação.
- `atlas_abrir_missao(pacote, agente, pedido, modo?)`: abre uma missão para um agente de um pacote. O cartão mostra o pacote, o agente, o modo e o texto completo. Devolve o número e o link; o andamento fica na tela daquele pacote.

Contas e senhas não são com o {{agente.casa.nome}}: para convidar alguém, o operador usa Configuração › Contas.
