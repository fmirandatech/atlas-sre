# Como publicar uma versão

*[English](RELEASING.md)*

O Atlas segue o [Versionamento Semântico](https://semver.org/lang/pt-BR/). A próxima versão sai das mensagens de commit desde a última, por isso o formato `type(area): what changed` importa.

| Commit | A partir da 1.0 | Antes da 1.0 |
|---|---|---|
| `fix:` | último número | último número |
| `feat:` | número do meio | número do meio |
| `feat!:` ou `BREAKING CHANGE:` | primeiro número | número do meio |

Durante a beta, cada versão só aumenta o número da beta: `v0.1.0-beta.1`, depois `v0.1.0-beta.2`.

## Uma versão, passo a passo
1. Os pull requests entram na `main` normalmente.
2. O [release-please](https://github.com/googleapis/release-please) mantém um pull request aberto, chamado `chore(main): release <versão>`, com a versão e o `CHANGELOG.md`.
3. Na hora de publicar, um mantenedor revisa esse pull request e o junta. A tag e a release do GitHub são criadas.
4. O mantenedor assina a versão (abaixo).

Nenhuma versão sai sem uma pessoa juntar esse pull request. Não crie tags nem releases à mão.

Para escolher a versão, ponha `Release-As: 0.1.0` no corpo de um commit. Para sair da beta, faça isso e também tire `versioning`, `prerelease` e `prerelease-type` do `release-please-config.json`.

## Assinatura
A assinatura prova que a versão veio do mantenedor, mesmo que a conta do GitHub seja invadida. A chave privada nunca vai para o GitHub nem para o CI, e o melhor é guardá-la numa máquina onde nenhum agente roda.

Uma vez só, crie a chave, com senha, e guarde uma cópia fora do computador:
```bash
ssh-keygen -t ed25519 -f ~/.ssh/atlas-release -C atlas-release
```

A cada versão:
```bash
.github/scripts/sign-release.sh v0.1.0-beta.3 ~/.ssh/atlas-release
```

O script assina um arquivo pequeno com a versão, o commit e o hash do conteúdo, e anexa os dois arquivos à release. O atualizador só instala versões assinadas por uma chave de `deploy/release-signers`, e usa a lista da versão **já instalada**. Por isso, uma chave nova entra primeiro numa versão assinada pela antiga.

Se o comando parecer parado depois de `Signing file`, ele está esperando a senha: num ambiente gráfico, o pedido pode abrir numa janela escondida atrás de outras. Para digitar a senha no terminal, ponha `env -u SSH_AUTH_SOCK SSH_ASKPASS_REQUIRE=never` antes do comando.

Uma vez por dia, um workflow confere a versão mais nova e abre uma issue se ela ainda não estiver assinada. Ele só procura os dois arquivos; não tem chave e não assina nada.

Se a chave for perdida, ponha a nova em `deploy/release-signers`, publique, e avise que essa versão se instala pelo terminal, com `git pull` e `./instalar.sh`.

## Quando a versão precisa do sudo
O atualizador não usa `sudo`. Se uma versão mudar algo no `instalar.sh` que precise dele, acrescente-a no `package.json`, e o atualizador manda a pessoa para o terminal:
```json
"atlas": { "pelo_terminal": ["0.2.0"] }
```

O banco também tem uma regra: a versão anterior precisa funcionar com o esquema da nova, porque a volta não restaura o backup. Acrescente tabelas e colunas; não apague nem renomeie as que a anterior usa.
