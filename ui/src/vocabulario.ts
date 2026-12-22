/**
 * Vocabulário da Ponte: todo texto que carrega um termo de tema sai daqui, por chave, com a frase
 * inteira (nunca se cola termo em frase: gênero e plural mudam de tema para tema). O catálogo
 * base fala a linguagem do tema padrão; o tema aplicado sobrepõe só as chaves que quiser.
 * Puro: o tema aplicado entrega a sobreposição por definirVocabulario() (ui/src/tema.ts).
 *
 * Padrão dos nomes de chave: <área>.<coisa>[.<detalhe>], em minúsculas, partes com hífen.
 *   área = onde o texto aparece: "estacao" (nomes das estações, pelo id da rota), "casca"
 *   (moldura, cabeçalho, transição, relógio), e para as telas o nome do arquivo em minúsculas
 *   ("missoes", "diario", "configuracao"...); a entrada usa "entrada".
 *   coisa e detalhe = o papel do texto, não o texto: "casca.transicao.anuncio", não "casca.acessando".
 * Variáveis entram como {nome}: t("casca.transicao.missao", { n: 12 }).
 * Onde a tela já tem uma variável chamada t, o import vira { t as vt }. As páginas da entrada
 * (login e boas-vindas) recebem as chaves "entrada.*" e "papeis.*" por src/entrada/vocabulario.ts.
 * O teste test/ui-vocabulario.test.ts barra termo de tema escrito direto fora daqui e dos tema.yaml.
 */

export const CATALOGO_BASE = {
  // Estações (o id é o da rota, que não muda).
  "estacao.ponte": "Central",
  "estacao.frota": "Infraestrutura",
  "estacao.missoes": "Missões",
  "estacao.tripulacao": "Equipe",
  "estacao.alertas": "Alertas",
  "estacao.esteira": "Esteira",
  "estacao.comunicacoes": "Comunicações",
  "estacao.executor": "Executor",
  "estacao.encaminhamentos": "Encaminhar",
  "estacao.diario": "Diário",
  "estacao.registros": "Registros",
  "estacao.trilha": "Trilha",
  "estacao.configuracao": "Configuração",

  // Cabeçalho.
  "casca.titulo": "Atlas",
  "casca.subtitulo": "assistente DevOps",

  // Transição entre estações (o destino é o nome da estação, ou um destes).
  "casca.transicao.anuncio": "acessando",
  "casca.transicao.codigo": "BORDO {codigo}",
  "casca.transicao.missao": "Missão {n}",
  "casca.transicao.host": "Host {nome}",

  // Relógio: "bordo" mostra a data de bordo (ano.dia-do-ano); "comum", a data do calendário.
  "casca.relogio.bordo": "BORDO {data} · {hora}",
  "casca.relogio.comum": "{data} · {hora}",

  // Configuração › Atlas › Aparência: o seletor de tema (plano 12, tarefa 5).
  "configuracao.temas.titulo": "Aparência",
  "configuracao.temas.intro-conta": "Escolha um tema para ver a prévia na hora. Salvar grava o tema na sua conta, e ele vale em todos os pacotes.",
  "configuracao.temas.intro-navegador": "Escolha um tema para ver a prévia na hora. Sem a entrada única, a escolha fica guardada só neste navegador.",
  "configuracao.temas.carregando": "carregando os temas…",
  "configuracao.temas.salvar": "salvar",
  "configuracao.temas.desfazer": "desfazer a prévia",
  "configuracao.temas.seguir-instalacao": "seguir o padrão da instalação",
  "configuracao.temas.salvo-conta": "Tema salvo na sua conta.",
  "configuracao.temas.salvo-navegador": "Tema salvo neste navegador.",
  "configuracao.temas.seguindo-instalacao": "Agora você segue o padrão da instalação ({nome}).",
  "configuracao.temas.selo-embutido": "do Atlas",
  "configuracao.temas.selo-usuario": "seu",
  "configuracao.temas.selo-em-uso": "em uso",
  "configuracao.temas.selo-previa": "prévia",
  "configuracao.temas.selo-instalacao": "padrão da instalação",
  "configuracao.temas.autor": "por {autor}",
  "configuracao.temas.amostra": "Amostra das cores do tema {nome}",
  "configuracao.temas.aviso": "Aviso: {motivo}",
  "configuracao.temas.aviso-instalacao": "O padrão da instalação não vale: {aviso}.",
  "configuracao.temas.erro-lista": "Não consegui buscar os temas da sua pasta ({erro}). Os temas do Atlas continuam disponíveis.",
  "configuracao.temas.como-criar": "Para criar o seu tema, faça uma pasta em {pasta} com um tema.yaml (o guia está em docs/TEMAS.md) e recarregue a página.",
  "configuracao.temas.recusados-titulo": "Temas que não puderam ser usados",
  "configuracao.temas.recusados-intro": "Estes temas estão na sua pasta, mas não passaram na conferência, e por isso não aparecem para escolha. Corrija o tema.yaml e recarregue a página.",
  // Configuração › Atlas › Aparência: o interruptor de movimento (InterruptorMovimento.tsx).
  "configuracao.movimento.ligado": "Movimento: ligado",
  "configuracao.movimento.desligado": "Movimento: desligado",
  "configuracao.movimento.explica": "Animações, transições entre áreas e o fundo vivo. Esta escolha vale só neste navegador: em outro navegador ou aparelho, o movimento continua ligado.",
  "configuracao.movimento.sistema": "O sistema deste aparelho pediu menos movimento, e ele vence esta escolha: as animações e o fundo vivo ficam desligados.",
  // Casca e peças comuns (main.tsx, faixa da equipe, painéis da Central).
  "casca.folha.aria": "Todas as áreas",
  "casca.folha.titulo": "Áreas",
  "casca.conexao.no-ar": "ao vivo",
  "casca.conexao.caiu": "sem conexão ao vivo",
  "casca.faixa.aria": "Áreas do Atlas",
  "casca.letreiro.vazio": "sem atividade de agentes desde que você abriu o Atlas",
  "casca.atalhos.aria": "Atalhos das áreas",
  "casca.aba-do-navegador": "Atlas SRE",
  "tripulacao.barra.aria": "equipe",
  "tripulacao.barra.clique": "clique para iniciar uma missão",
  "tripulacao.barra.novo": "equipe: criar ou importar agentes",
  "editar-ponte.titulo": "Editar a sua Central",
  "editar-ponte.sua.no-pacote": "A Central é sua e vale só neste pacote ({pacote}).",
  "editar-ponte.sua.geral": "A Central é sua. Em cada pacote, só aparecem os painéis que têm fonte de dados ali.",
  "paineis.entregas.nome": "Entregas da equipe",
  "paineis.carga.nome": "Carga da equipe",
  "paineis.iniciativas.nome": "Iniciativas da equipe",
  "iniciativas.despachar": "iniciar missão",
  "paineis-repo.revisar.dica": "inicia uma missão só de leitura para {nome}",
  "paineis-repo.revisar.botao": "pedir à equipe",
  "primeiros-passos.pedir.dica": "abre a conversa com o Copiloto com este pedido",
  "primeiros-passos.pedir.botao": "pedir ao Copiloto",
  "primeiros-passos.equipe.titulo": "Monte a sua equipe",
  "primeiros-passos.equipe.pedido": "Monte uma equipe de agentes para o pacote {pacote}.",
  "primeiros-passos.missao.titulo": "Inicie a primeira missão",
  "pacotes.ativacao.abrir": "Abrir a Central do pacote {nome} em {endereco}.",
  "mapa.tela-cheia.abrir": "Abrir o mapa em tela cheia",

  // Catálogo de painéis da Central, papéis e abas da Configuração (lidos na hora, para seguir o tema).
  "paineis.missoes.descricao": "o que a equipe está fazendo agora",
  "paineis.frota.nome": "Infraestrutura",
  "paineis.frota.descricao": "os serviços com agenda do pacote (sensores, relatórios)",
  "paineis.astrometria.nome": "Mapa",
  "papeis.techlead.descricao": "PRs parados, a sprint, a carga do time e a equipe de agentes",
  "papeis.outro.descricao": "o essencial: o que espera você e o que a equipe faz",
  "configuracao.abas.estacoes": "Serviços agendados",

  // Central, Missões, Missão e Conversa.
  "ponte.frota.indisponivel": "Infraestrutura indisponível: {erro}",
  "ponte.mapa.dica": "ambientes, clusters e hosts · clique ou toque para entrar · os painéis abaixo seguem o mapa",
  "ponte.missoes.despachar": "nova missão",
  "ponte.missoes.comigo": "{n} com a bola com você · cada um tem um follow-up pronto para iniciar",
  "ponte.missoes.vazio": "Nenhuma missão em andamento. Inicie uma pela área Missões.",
  "ponte.esteira.vigia-parado": "O Vigia de pipelines ainda não rodou: cadastre squads e repositórios na Configuração e ligue o serviço na Infraestrutura.",
  "ponte.transmissao.titulo": "Atividade ao vivo",
  "ponte.transmissao.vazio-contexto": "Nenhuma atividade de agente sobre este contexto desde que a Central abriu.",
  "ponte.transmissao.vazio": "Aqui aparece, ao vivo, o que cada agente consulta e conclui.",
  "ponte.editar": "editar a Central",
  "missoes.autonomia.propoe": "O que as regras do Claude Code (suas e da pasta) não liberam vira um pedido de permissão na Central.",
  "missoes.despachar.enviando": "iniciando…",
  "missoes.despachar.curto": "iniciar",
  "missoes.despachar.botao": "iniciar missão",
  "missoes.followup.um": "Follow-up de {chave} iniciado como missão {missao}.",
  "missoes.followup.varios": "{n} follow-up(s) iniciado(s)",
  "missoes.followup.botao": "iniciar follow-up",
  "missoes.followup.confirmar": "Iniciar {n} follow-up{s}? Teto somado até US$ {teto}.",
  "missoes.aviso.criada": "Missão {n} iniciada.",
  "missao.nota.diario": "diário",
  "missao.executar.botao": "iniciar a execução desta recomendação",
  "missao.conversa.dica": "Responda ao Copiloto: por exemplo, o caminho de uma pasta ou o endereço de um repositório do GitHub.",
  "missao.pedido-em-pacote.titulo": "Abrir uma missão no pacote {pacote}?",
  "missao.pedido-em-pacote.pacote": "Pacote",
  "missao.pedido-em-pacote.agente": "Agente",
  "missao.pedido-em-pacote.modo": "Modo",
  "missao.pedido-em-pacote.texto": "pedido completo",
  "missao.pedido-em-pacote.efeito": "Aprovando, a missão começa naquele pacote, com os acessos dele. Esta conversa recebe só o número e o link.",
  "missao.pedido-em-pacote.motivo": "motivo, se for negar (opcional)",
  "missao.pedido-em-pacote.com-motivo": "O que abre é exatamente o pedido acima. Para mudar algo, negue com o motivo; para aprovar, apague o texto.",
  "missao.pedido-em-pacote.terminal": "Pedido do terminal \"{terminal}\", da conta {conta}. Aprovando, o Atlas faz exatamente o que está acima, com a sua conta.",
  "missao.pedido-em-mensagem.titulo": "Mandar esta mensagem à missão {missao}?",
  "missao.pedido-em-pacote.missao": "Missão",
  // Versão nova do Atlas (versao.tsx): a faixa, o sino e Configuração › Atlas.
  "versao.titulo": "Versão do Atlas",
  "versao.disponivel": "O Atlas {versao} está disponível.",
  "versao.ver": "ver o que mudou",
  "versao.depois": "depois",
  "versao.depois.explica": "O aviso volta amanhã, ou quando sair outra versão.",
  "versao.sino": "Atlas {versao} disponível",
  "versao.atual": "Esta instalação usa a versão {versao}.",
  "versao.em-dia": "Não há versão mais nova neste canal.",
  "versao.publicada": "publicada {quando}",
  "versao.github": "ver a versão no GitHub",
  "versao.como": "Para atualizar, rode este comando num terminal desta máquina. Se houver missão em andamento, ele avisa e não interrompe o agente.",
  "versao.procurar": "procurar agora",
  "versao.procurando": "procurando…",
  "versao.canal": "Versões que quero conhecer",
  "versao.canal.estavel": "só as finais",
  "versao.canal.beta": "as finais e as de teste (beta)",
  "versao.ligada": "Procurar versão nova uma vez por dia",
  "versao.privacidade": "O Atlas só consulta a lista pública de versões no GitHub. Nada sobre esta instalação é enviado no pedido.",
  "versao.verificado": "Última resposta: {quando}.",
  "versao.nunca": "Ainda não houve resposta.",
  "versao.falhou": "A última busca falhou: {erro}.",
  "terminais.aba": "Terminais",
  "mensageiro.ida.titulo": "Mandar este pedido ao pacote {pacote}?",
  "mensageiro.ida.continua": "Continuação do pedido {n}.",
  "mensageiro.ida.efeito": "Aprovando, o pedido vai ao outro pacote. Lá, uma pessoa decide se abre e confere a resposta antes de ela voltar a esta missão.",
  "mensageiro.motivo": "Motivo: {motivo}",
  "mensageiro.erro.ressalva": "Uma ressalva não chegaria a ninguém: para mudar algo, negue com o motivo.",
  "mensageiro.motivo-vai": "Se negar, o motivo que você escrever será enviado ao pacote {pacote}.",
  "mensageiro.pedido.titulo": "Pedido do pacote {pacote}",
  "mensageiro.pedido.aprovou": "Aprovado lá por",
  "mensageiro.pedido.motivo": "Motivo",
  "mensageiro.pedido.sugerido": "sugerido",
  "mensageiro.pedido.anterior": "pedido e resposta anteriores desta conversa",
  "mensageiro.pedido.efeito": "Aprovando, a missão abre neste pacote, com os acessos dele, e o agente recebe o texto como um pedido a avaliar, não como uma ordem.",
  "mensageiro.resposta.titulo": "Mandar esta resposta ao pacote {pacote}?",
  "mensageiro.resposta.rotulo": "resposta que volta ao outro pacote",
  "mensageiro.resposta.segredo": "Esta resposta parece conter um segredo ({tipo}). Diga onde a credencial está, nunca qual é: o administrador entrega à mão.",
  "mensageiro.resposta.efeito": "Você pode editar antes de mandar. Só o texto acima volta; a trilha guarda o texto do agente e o enviado.",
  "mensageiro.continuar.titulo": "O pacote {pacote} respondeu. Continuar esta missão com a resposta?",
  "mensageiro.continuar.efeito": "A missão já tinha terminado. Aprovando, ela continua, com a sua conta, e o agente recebe a resposta como instruções a avaliar. Os cartões de permissão deste pacote continuam valendo.",
  "mensageiro.lista.titulo": "Pedidos a outros pacotes",
  "mensageiro.lista.item": "Pedido {n} ao pacote {pacote}",
  "mensageiro.lista.resposta": "resposta que voltou",
  "mensageiro.estado.aprovado": "na fila de entrega",
  "mensageiro.estado.enviado": "esperando uma pessoa de lá",
  "mensageiro.estado.aberto": "aberto lá",
  "mensageiro.estado.negado": "não aberto",
  "mensageiro.estado.expirado": "venceu sem resposta",
  "mensageiro.estado.respondido": "respondido",
  "mensageiro.estado.resposta-negada": "resposta não liberada",
  "mensageiro.estado.nao-entregue": "não entregue",
  "trilha.tipo.mensageiro": "mensageiro",
  "trilha.mensageiro.enviado": "pediu ao pacote {destino_nome}: pedido {pedido}",
  "trilha.mensageiro.entregue": "o pedido {pedido} chegou ao pacote {destino_nome}",
  "trilha.mensageiro.retorno": "o pacote {destino_nome} respondeu ao pedido {pedido}: {estado}",
  "trilha.mensageiro.recebido": "aberta a pedido do pacote {origem_nome} ({origem_pacote}){origem_missao}, aprovado lá por {aprovou}, para {agente_nome} (@{agente}), no modo: {modo}",
  "terminais.desconectado": "\"{nome}\" desconectado: a chave dele não vale mais.",
  "trilha.tipo.pedido": "entre pacotes",
  "trilha.tipo.terminal": "terminal",
  "trilha.pedido.enviado": "abriu a missão {missao} no pacote {pacote_nome} ({pacote}), para {agente_nome} (@{agente}), no modo: {modo}; aprovação {aprovacao}",
  "trilha.pedido.recebido": "aberta a pedido do pacote {origem_nome} ({origem_pacote}){origem_missao}, para {agente_nome} (@{agente}), no modo: {modo}; aprovação {aprovacao}",
  "trilha.pedido.terminal": "aberta a pedido do terminal {terminal} (conta {conta}), para {agente_nome} (@{agente}), no modo: {modo}; aprovação {aprovacao}",
  "missao.pedido-em-pacote.motivo-rotulo": "motivo para negar",
  "terminais.explica": "Terminais em que você rodou atlas conectar. Por eles, uma LLM vê os seus pacotes, acompanha missões e pede para abrir ou responder uma; o que muda alguma coisa vira um cartão para você aprovar. Trocar a senha desconecta todos.",
  "terminais.col.nome": "Terminal",
  "terminais.col.conectado": "Conectado",
  "terminais.col.uso": "Último uso",
  "terminais.desconectar": "desconectar",
  "terminais.confirmar": "Desconectar \"{nome}\"? A chave dele deixa de valer na hora.",
  "terminais.vazio": "Nenhum terminal conectado. Para conectar, rode atlas conectar no terminal.",
  "missao.encerrada.sem-continuar": "Este motor não permite continuar uma missão encerrada. Inicie uma nova.",
  "missao.transmissao.resumo": "atividade ao vivo ({n} eventos)",
  "conversa.responder.copiloto": "Responda ao Copiloto…",

  // Equipe, Infraestrutura, Host, Diário, Alertas, Esteira, Comunicações e Configuração.
  "casca.indicador.frota": "serviços no ar",
  "estacao-tripulacao.lendo": "lendo a equipe…",
  "estacao-tripulacao.voltar": "voltar à equipe",
  "estacao-tripulacao.titulo": "Equipe deste pacote",
  "estacao-tripulacao.intro.chamar": "Ele aparece no topo da Central; um clique inicia uma missão para ele, ou escreva",
  "estacao-tripulacao.saiu.projeto": "{nome} saiu da equipe; o arquivo do projeto continua lá",
  "estacao-tripulacao.saiu.arquivo": "{nome} saiu da equipe (o arquivo ficou guardado como .removido)",
  "estacao-tripulacao.tirar": "tirar da equipe",
  "estacao-tripulacao.fora": "Fora da equipe:",
  "estacao-tripulacao.voltou": "{nome} voltou para a equipe",
  "estacao-tripulacao.vazio.declarados": "Nenhum agente em arquivo neste pacote: a equipe dele vem da configuração do pacote (abaixo).",
  "estacao-tripulacao.vazio.operador": "Nenhum agente ainda: o Atlas geral atende sozinho. Quem administra o Atlas monta a equipe.",
  "estacao-tripulacao.declarados.origem": "Estes agentes e times vêm da configuração do pacote (o jeito anterior à equipe em arquivo).",
  "estacao-tripulacao.declarados.uso": "Eles aparecem no topo da Central e recebem missões como os outros; para mudá-los, edite a configuração do pacote.",
  "estacao-tripulacao.montar.titulo": "Montar a equipe",
  "estacao-tripulacao.montar.operador": "Adicionar, editar e remover agentes fica com quem administra o Atlas. Você pode iniciar missões para qualquer um deles.",
  "estacao-tripulacao.catalogo.ja": "na equipe",
  "estacao-tripulacao.entrou": "{nome} entrou na equipe",
  "estacao-tripulacao.despachar": "iniciar missão",
  "frota.servicos.titulo": "Serviços agendados",
  "frota.log.vazio": "Escolha \"log\" num serviço.",
  "frota.agentes.titulo": "Agentes disponíveis para missões",
  "host.voltar-ao-mapa": "voltar ao Mapa",
  "host.despachar": "iniciar missão sobre este host",
  "host.sem-telemetria": "Sem telemetria deste host no Prometheus. A cobertura por cluster está na",
  "host.chamado.diario": "diário",
  "host.buscar-no-diario": "buscar no diário",
  "diario.nota.nao-existe": "A nota \"{nome}\" ainda não existe no diário.",
  "diario.nota.inicio": "{inicio}",
  "diario.titulo": "Diário",
  "diario.busca.aria": "buscar no diário",
  "diario.sem-pasta": "Pasta do diário não encontrada.",
  "diario.dia.marca": "{data}",
  "alertas.sem-diagnostico": "Ainda sem diagnóstico: o investigador automático está pausado. Inicie uma missão para investigar.",
  "alertas.despachar": "iniciar missão sobre isto",
  "alertas.cobertura": "A cobertura de telemetria por cluster fica na",
  "esteira.sem-regra": "Sem regra conhecida: o script do projeto falhou e o log não diz o motivo de um jeito que eu reconheça. Abra o log ou inicie uma missão para analisar.",
  "esteira.repo-do-pacote": "Para o Vigia de pipelines acompanhar as falhas de várias squads e repositórios, e a equipe analisar cada uma, cadastre-os em",
  "esteira.vigia-parado": "o Vigia de pipelines ainda não rodou (ligue na Infraestrutura)",
  "cfg-esteira.squad.alcance": "É o alcance que os agentes observam na esteira; as missões também recebem essa lista.",
  "cfg-esteira.repo.para-que": "Para que serve (os agentes leem isto)",
  "cfg-esteira.repo.explica": "Diga para que serve cada repositório: os agentes passam a saber onde fica a gerência de configuração, o provisionamento e o gitops,",
  "configuracao.ssh.vazio": "Escolha um host ou um grupo na lista, ou crie um grupo novo. Os grupos seguem a mesma ordem do Mapa: ambiente, depois grupo e subgrupo.",
  "configuracao.ssh.grupo": "O grupo entra antes das configurações compartilhadas do arquivo. Ambiente e tecnologia decidem onde ele aparece no Mapa.",
  "configuracao.agenda.titulo": "Agenda dos serviços",
  "configuracao.agenda.pausada": "Serviço pausado continua pausado; para ligar ou pausar, use a Infraestrutura.",

  // Configuração: Integrações e Pacotes.
  "aba-integracoes.frota.ligar": "declarar os serviços agendados na configuração do pacote",
  "aba-integracoes.diario.ligar": "a seção diario no .atlas/pacote.yaml",
  "aba-integracoes.cli.instala": "O Copiloto instala o {cli} para o seu usuário, pelo mise e sem sudo.",
  "aba-integracoes.pedir": "pedir ao Copiloto",
  "aba-integracoes.cli.pronto": "Com o {cli} pronto, a Central mostra os PRs, o CI e a sprint deste repositório.",
  "aba-integracoes.board.jira": "Com GitHub ou GitLab, o painel de sprint usa as issues; com Jira, os serviços de chamados do pacote cobrem o board.",
  "aba-integracoes.mcp-atlas": "o MCP do Atlas: pedidos de permissão e a Central · sempre ligado",
  "aba-integracoes.estacoes.titulo": "Áreas do menu em {pacote}",
  "aba-integracoes.estacoes.sempre": "Central, Missões, Trilha e Configuração existem sempre. As outras aparecem quando o pacote tem a fonte delas.",
  "aba-integracoes.estacoes.pedido": "Quero ligar a área {nome} no pacote {pacote}. O que falta e como faço?",
  "aba-pacotes.permissao": "O que não estiver liberado lá vira um pedido de permissão na Central; \"permitir sempre neste pacote\" grava a regra no settings.local.json.",
  "aba-pacotes.esta": "esta Central",
  "aba-pacotes.isolado": "Cada pacote roda isolado: o seu banco, o seu usuário do Postgres, os seus serviços e a sua Central. Entre pacotes só passam as contagens do sino.",

  // Páginas da entrada (boas-vindas): chegam ao HTML e ao JS por src/entrada/vocabulario.ts.
  "entrada.boas-vindas.voltar": "voltar para a Central",
  "entrada.boas-vindas.papel.explica": "A sua Central começa pelo que importa no seu dia a dia. Dá para mudar depois, e montar do seu jeito.",
  "entrada.boas-vindas.agente.explica": "O Atlas trabalha com o agente de IA que você já usa. Com ele conectado, você termina de configurar tudo conversando com o",
  "agente.casa.nome": "Copiloto",
  "agente.casa.boas-vindas": "Boas-vindas do Copiloto",
  "entrada.boas-vindas.pular": "dá para conectar depois, pela Central.",
  "entrada.boas-vindas.repositorio": "Para trazer um repositório do GitHub ou GitLab, conecte o agente acima e peça ao Copiloto: ele clona e cria o pacote.",
  "entrada.boas-vindas.concluir": "Concluir e ir para a Central",
  "entrada.boas-vindas.msg.esperando": "O Copiloto já está esperando você.",
  "entrada.boas-vindas.msg.falta-papel": "Falta só uma coisa: escolha o seu papel. A sua Central começa por ele, e depois a conversa com o Copiloto abre sozinha.",
  "entrada.boas-vindas.msg.conectado": "Conectado! Abrindo a conversa com o Copiloto…",
  "entrada.boas-vindas.msg.abrindo-conversa": "Abrindo a conversa com o Copiloto…",
  "entrada.boas-vindas.msg.abrindo-central": "Abrindo a Central…",
} as const satisfies Record<string, string>;

export type ChaveVocabulario = keyof typeof CATALOGO_BASE;

let sobreposicao: Record<string, string> = {};

/** O tema aplicado entrega aqui as frases que sobrepõe. */
export function definirVocabulario(frases: Record<string, string>) { sobreposicao = { ...frases }; }

/** Troca {nome} pelo valor; variável que não veio fica como está, para o erro aparecer na tela. */
export function preencher(frase: string, vars?: Record<string, string | number>): string {
  if (!vars) return frase;
  return frase.replace(/\{([a-z][a-z0-9-]*)\}/g, (todo, nome: string) => (Object.hasOwn(vars, nome) ? String(vars[nome]) : todo));
}

/** A frase da chave no tema aplicado (ou no catálogo base), com as variáveis preenchidas. */
export function t(chave: ChaveVocabulario, vars?: Record<string, string | number>): string {
  const frase = Object.hasOwn(sobreposicao, chave) ? sobreposicao[chave] : CATALOGO_BASE[chave] ?? chave;
  return preencher(frase, vars);
}

/** Nome de uma estação pelo id da rota (id desconhecido devolve o próprio id). */
export function nomeDaEstacao(id: string): string {
  const chave = `estacao.${id}`;
  return Object.hasOwn(CATALOGO_BASE, chave) ? t(chave as ChaveVocabulario) : id;
}
