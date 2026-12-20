# Serviços do Atlas SRE (systemd do usuário)

O caminho recomendado para instalar é o `./instalar.sh` da raiz, descrito em `docs/INSTALAR.md`. Esta página explica o que ele monta, para quem quer conferir, ajustar ou fazer à mão.

## As peças
- **`atlas-entrada.service`**: o endereço único (`127.0.0.1:8780`), com login. Lê `~/.config/atlas/entrada.env`.
- **`atlas-core@<id>.service` e `atlas-web@<id>.service`**: os dois serviços de cada pacote. O `<id>` é o do pacote em `~/.config/atlas/pacotes.yaml` (modelo em `deploy/pacotes.exemplo.yaml`).
- **`atlas-provisionar@<id>.service`**: roda uma vez para cada pacote. Cria o usuário e o banco do Postgres do pacote, grava a credencial dele em `~/.config/atlas/secrets-<id>.env`, aplica o schema e liga os serviços do pacote. É o único que lê a credencial de administração do banco (`~/.config/atlas/secrets-admin.env`).
- **`atlas-executor@<id>`** e os serviços agendados de cada pacote: ficam instalados, mas desligados, até você ligar.

Os arquivos de `deploy/` são modelos. Quem os preenche (caminho do Node, raiz do Atlas, `PATH`) e grava em `~/.config/systemd/user` é o `node src/instalar.ts`, que não liga nada sozinho e não troca um arquivo diferente sem `--sobrescrever` (o `./instalar.sh` usa essa opção, e a versão anterior fica em `.antes`). Use `node src/instalar.ts --ver` para ver o que ele faria.

## Fazer à mão o que o `instalar.sh` faz
Com o Node 24, o Postgres ligado e um usuário de administração do banco gravado em `~/.config/atlas/secrets-admin.env` (`ATLAS_DB_ADMIN_USER` e `ATLAS_DB_ADMIN_PASSWORD`, permissão 600):

```bash
npm ci && npm run ui:build
sudo loginctl enable-linger "$USER"
node src/instalar.ts --sem-build --sem-banco
systemctl --user daemon-reload
systemctl --user start atlas-provisionar@entrada      # o banco da entrada
systemctl --user enable --now atlas-entrada
node src/casa.ts                                      # registra o pacote Atlas, a sala de controle
systemctl --user start atlas-provisionar@atlas
systemctl --user restart atlas-entrada
```

Depois, abra `http://localhost:8780`.

## Dia a dia

| Para | Comando |
|---|---|
| Ver o que está rodando | `systemctl --user list-units 'atlas*'` e `systemctl --user list-timers 'atlas*'` |
| Registros da entrada | `journalctl --user -u atlas-entrada -f` |
| Registros de um pacote | `journalctl --user -u atlas-core@<id> -f` |
| Reiniciar um pacote | `systemctl --user restart atlas-core@<id> atlas-web@<id>` |
| Acompanhar a criação de um pacote | `journalctl --user -u atlas-provisionar@<id>` |

## Rede e segredos
- A entrada, o atlas-core e o atlas-web escutam só em `127.0.0.1`. Para outros aparelhos, um proxy com TLS na frente da entrada (`deploy/Caddyfile.exemplo` e `docs/INSTALAR.md`).
- Os segredos ficam em `~/.config/atlas/`, com permissão 600, e nunca entram em repositório.
- O banco é o Postgres. As migrações são idempotentes e rodam na criação do pacote e na partida.

## Modo de um pacote só, sem a entrada
O código ainda aceita o arranjo anterior ao registro de pacotes: um `atlas.config.yaml` e um `config.env` na raiz (modelos em `deploy/`), com `atlas-core.service` e `atlas-web.service` ligados por `node src/instalar.ts --ativar`. Nesse modo **não há login**: a interface atende direto em `127.0.0.1`, e a proteção é só o fato de nada estar exposto. Ele serve para desenvolvimento. Para uso de verdade, prefira a entrada única.
