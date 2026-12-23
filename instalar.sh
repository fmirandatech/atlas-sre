#!/bin/sh
# Atlas: instalação de um comando (Linux com systemd).
#   ./instalar.sh
# Idempotente: rodar de novo confere e atualiza (depois de um git pull, é assim que se atualiza). Pede o sudo uma vez (Postgres e serviços que
# continuam depois que você sai da sessão). Nenhuma senha é digitada nem mostrada: o instalador
# gera e guarda em ~/.config/atlas (arquivos só seus, modo 600).
set -eu

RAIZ=$(cd "$(dirname "$0")" && pwd)
CFG="$HOME/.config/atlas"
LOG="${TMPDIR:-/tmp}/atlas-instalar.log"
PASSO=0
passo() { PASSO=$((PASSO + 1)); printf '\n\033[1;33m[%s] %s\033[0m\n' "$PASSO" "$1"; }
ok() { printf '    %s\n' "$1"; }
falha() { printf '\n\033[1;31mNão deu para seguir: %s\033[0m\n%s\nDepois de resolver, rode ./instalar.sh de novo: ele continua de onde parou.\n' "$1" "${2:-}"; exit 1; }
senha() { od -An -N24 -tx1 /dev/urandom | tr -d ' \n'; }

# Os pacotes que já existem e estão ligados: têm credencial do banco e o núcleo habilitado.
pacotes_ligados() {
  for ARQ in "$CFG"/secrets-*.env; do
    [ -f "$ARQ" ] || continue
    ID=$(basename "$ARQ" .env); ID=${ID#secrets-}
    case $ID in admin|entrada) continue ;; esac
    if systemctl --user is-enabled --quiet "atlas-core@$ID" 2>/dev/null; then echo "$ID"; fi
  done
}

# Quantas missões do pacote $1 têm um agente trabalhando ou esperando resposta (parariam ao reiniciar).
missoes_em_andamento() {
  systemctl --user is-active --quiet "atlas-core@$1" || { echo 0; return 0; }
  BANCO=$(sed -n 's/^ATLAS_DB_USER=\([a-z_][a-z0-9_]*\)$/\1/p' "$CFG/secrets-$1.env")
  sudo -u postgres psql -XAtq -d "$BANCO" -c "SELECT count(*) FROM atlas.missoes WHERE estado IN ('rodando','aguardando') AND fase IS DISTINCT FROM 'plano-pronto'" 2>/dev/null || echo 0
}

# Baixa para um arquivo e só então roda: com o download direto no sh, a falha da rede passaria calada. Três tentativas.
instalar_mise() {
  ARQ=$(mktemp); N=1
  until curl -fsSL -m 60 -o "$ARQ" https://mise.run 2>>"$LOG"; do
    [ $N -lt 3 ] || { rm -f "$ARQ"; falha "não consegui baixar o mise (https://mise.run), que instala o Node." "Confira a internet desta máquina. O erro está em $LOG."; }
    N=$((N + 1)); ok "a rede falhou; tentando de novo ($N de 3)"; sleep 3
  done
  sh "$ARQ" >>"$LOG" 2>&1 || { rm -f "$ARQ"; falha "o instalador do mise falhou." "Veja o que ele disse em $LOG, ou instale à mão: https://mise.jdx.dev"; }
  rm -f "$ARQ"
}

# ---------------------------------------------------------------------------------------------
passo "Conferindo a máquina"
[ "$(uname -s)" = "Linux" ] || falha "por enquanto o instalador é só para Linux." "macOS e Windows ainda não são atendidos. Veja o roteiro: https://github.com/fmirandatech/atlas-sre/blob/main/README.pt-BR.md#roteiro"
command -v systemctl >/dev/null 2>&1 || falha "esta máquina não usa systemd." "O Atlas roda como serviços do systemd do seu usuário."
if command -v apt-get >/dev/null 2>&1; then GERENCIADOR=apt
elif command -v dnf >/dev/null 2>&1; then GERENCIADOR=dnf
elif command -v pacman >/dev/null 2>&1; then GERENCIADOR=pacman
else falha "não reconheci o gerenciador de pacotes (apt, dnf ou pacman)." "Instale o Postgres à mão e rode de novo."; fi
command -v curl >/dev/null 2>&1 || falha "falta o curl." "Instale com o gerenciador de pacotes da sua distribuição."
ok "Linux com systemd, pacotes por $GERENCIADOR."

# ---------------------------------------------------------------------------------------------
passo "Node 24 (pelo mise, só para o seu usuário)"
export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:$PATH"
if ! command -v mise >/dev/null 2>&1; then
  ok "instalando o mise em ~/.local/bin"
  instalar_mise
fi
mise install -q node@24 >"$LOG" 2>&1 || falha "não consegui instalar o Node 24 pelo mise." "Veja o que ele disse em $LOG. Se foi a rede, é só rodar de novo."
NODE="$(mise where node@24)/bin/node"
NPM="$(mise where node@24)/bin/npm"
export NPM_CONFIG_UPDATE_NOTIFIER=false   # o aviso de versão nova do npm não é do instalador
[ -x "$NODE" ] || falha "o Node 24 não ficou disponível em $NODE."
export PATH="$(dirname "$NODE"):$PATH"   # o npm e os scripts dele chamam "node" pelo nome
ok "Node $("$NODE" --version)"

# ---------------------------------------------------------------------------------------------
passo "Postgres (o banco onde o Atlas guarda missões e trilha)"
echo "    O sudo pode pedir a sua senha agora: é para instalar e ligar o Postgres e deixar os serviços do Atlas"
echo "    rodando quando você sair da sessão (loginctl enable-linger)."
if ! command -v psql >/dev/null 2>&1 || ! systemctl list-unit-files 2>/dev/null | grep -q '^postgresql'; then
  case $GERENCIADOR in
    apt) sudo DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y -qq postgresql >"$LOG" 2>&1 || falha "o apt não instalou o Postgres." "Veja o que ele disse em $LOG." ;;
    dnf) sudo dnf install -y -q postgresql-server postgresql >"$LOG" 2>&1 || falha "o dnf não instalou o Postgres." "Veja o que ele disse em $LOG."
         [ -d /var/lib/pgsql/data/base ] || sudo postgresql-setup --initdb >/dev/null ;;
    pacman) sudo pacman -S --noconfirm --needed postgresql >"$LOG" 2>&1 || falha "o pacman não instalou o Postgres." "Veja o que ele disse em $LOG."
         [ -d /var/lib/postgres/data/base ] || sudo -u postgres initdb -D /var/lib/postgres/data >/dev/null ;;
  esac
fi
# No Fedora e no Arch, a conexão local por TCP vem como "ident"/"trust": o Atlas usa usuário e senha.
for HBA in /var/lib/pgsql/data/pg_hba.conf /var/lib/postgres/data/pg_hba.conf; do
  if sudo test -f "$HBA" && sudo grep -Eq '^host +all +all +127\.0\.0\.1/32 +(ident|trust)' "$HBA"; then
    sudo sed -i -E 's/^(host +all +all +(127\.0\.0\.1\/32|::1\/128) +)(ident|trust)/\1scram-sha-256/' "$HBA"
    REINICIAR_PG=1
  fi
done
sudo systemctl enable --now postgresql >/dev/null 2>&1 || falha "não consegui ligar o Postgres." "Veja: sudo systemctl status postgresql"
[ "${REINICIAR_PG:-0}" = 1 ] && sudo systemctl restart postgresql
ok "Postgres no ar."
case $(systemctl --user is-active atlas-atualizar.service 2>/dev/null || true) in
  active|activating) falha "o Atlas está se atualizando agora." "Espere terminar: journalctl --user -fu atlas-atualizar" ;;
esac
# Atualização: os serviços reiniciam no fim, e isso interromperia um agente no meio do trabalho.
for ID in $(pacotes_ligados); do
  N=$(missoes_em_andamento "$ID")
  [ "$N" = 0 ] || falha "há $N missão(ões) em andamento no pacote $ID, e a atualização reinicia os serviços." "Espere terminar, ou interrompa pela tela."
done

# ---------------------------------------------------------------------------------------------
passo "Usuário de administração do banco (senha gerada, guardada só para você)"
mkdir -p "$CFG" && chmod 700 "$CFG"
# Sem superusuário: LOGIN CREATEDB CREATEROLE NOSUPERUSER basta para o provisionador (src/admin-postgres.ts).
# O SQL sai antes para uma variável: sem pipefail no sh, um erro do node no meio do cano passaria calado.
SQL_ADMIN=$("$NODE" "$RAIZ/src/admin-postgres.ts" novo atlas_admin) || falha "não consegui montar o SQL do administrador do banco." "Rode \"$NODE src/admin-postgres.ts novo atlas_admin\" em $RAIZ para ver o erro."
printf '%s\n' "$SQL_ADMIN" | sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 >/dev/null \
  || falha "não consegui criar o usuário de administração do banco." "Veja: sudo -u postgres psql -c '\\du atlas_admin'"
if [ ! -s "$CFG/secrets-admin.env" ]; then
  S=$(senha)
  # A senha vai pela entrada padrão do psql, não pela linha de comando (que outros usuários veem no ps).
  printf "ALTER ROLE atlas_admin PASSWORD '%s';\n" "$S" | sudo -u postgres psql -X -q -v ON_ERROR_STOP=1 >/dev/null
  umask 077; printf '# Administração do Postgres para o provisionador do Atlas (gerado pelo instalador; não compartilhe)\nATLAS_DB_ADMIN_USER=atlas_admin\nATLAS_DB_ADMIN_PASSWORD=%s\n' "$S" > "$CFG/secrets-admin.env"; umask 022
  ok "criado (em $CFG/secrets-admin.env)."
else ok "já existe."; fi
# Instalação de antes, com o administrador superusuário: rebaixa para o mínimo, dando antes a ele os papéis
# dos pacotes que já existem (numa transação só; se algo falhar, nada muda e o instalador avisa).
if [ "$(sudo -u postgres psql -XAtqc "SELECT rolsuper FROM pg_roles WHERE rolname = 'atlas_admin'")" = "t" ]; then
  VERSAO_PG=$(sudo -u postgres psql -XAtqc 'SHOW server_version_num')
  if SQL_REBAIXAR=$("$NODE" "$RAIZ/src/admin-postgres.ts" rebaixar atlas_admin "$VERSAO_PG" "$CFG") \
     && printf '%s\n' "$SQL_REBAIXAR" | sudo -u postgres psql -X -q -1 -v ON_ERROR_STOP=1 >/dev/null; then
    ok "administrador do banco sem superusuário (os pacotes que já existem continuam com ele)."
  else
    ok "atenção: não consegui tirar o superusuário do atlas_admin; ele continua como estava. Veja \"Administrador do Postgres sem superusuário\" em docs/INSTALAR.md."
  fi
fi

# ---------------------------------------------------------------------------------------------
passo "Código do Atlas (dependências e a tela)"
cd "$RAIZ"
"$NPM" ci --no-audit --no-fund --loglevel=error >/dev/null || falha "o npm ci falhou." "Rode \"$NPM ci\" em $RAIZ para ver o erro."
"$NPM" run -s ui:build >/dev/null 2>&1 || falha "o build da tela falhou." "Rode \"$NPM run ui:build\" em $RAIZ para ver o erro."
ok "pronto."

# ---------------------------------------------------------------------------------------------
passo "Serviços do Atlas"
sudo loginctl enable-linger "$(id -un)" || falha "não consegui ligar o linger." "Sem ele, os serviços param quando você sai da sessão."
"$NODE" src/instalar.ts --sem-build --sem-banco --sobrescrever >/dev/null || falha "o instalador dos serviços falhou." "Rode \"$NODE src/instalar.ts --sem-build --sem-banco --sobrescrever\" em $RAIZ para ver o erro."
systemctl --user daemon-reload
systemctl --user enable atlas-atualizar-retomar.service >/dev/null 2>&1 || true   # só age se uma atualização parar no meio
ok "unidades instaladas."

esperar_provisionamento() {  # $1 = id do pacote
  i=0
  while [ $i -lt 90 ]; do
    if [ -f "$CFG/provisionar-$1.json" ]; then
      if grep -q '"passo":"no ar"' "$CFG/provisionar-$1.json"; then return 0; fi
      if grep -q '"ok":false' "$CFG/provisionar-$1.json"; then return 1; fi
    fi
    sleep 2; i=$((i + 1))
  done
  return 1
}

# O comando atlas ($3/atlas): a LLM do terminal opera o Atlas com a conta da pessoa. Outro programa com esse nome
# não é sobrescrito: aí o comando vira atlas-sre. Imprime o caminho criado.
instalar_programa() {
  prog="$3/atlas"
  outro=$(command -v atlas 2>/dev/null || true)
  # outro atlas no PATH, fora daqui (uma ferramenta de banco de dados usa esse nome), ou o daqui que não é nosso
  if { [ -n "$outro" ] && [ "$outro" != "$prog" ]; } || [ -L "$prog" ] || { [ -e "$prog" ] && ! grep -q "atlas-sre: programa do terminal" "$prog" 2>/dev/null; }; then prog="$3/atlas-sre"; fi
  if [ -L "$prog" ] || { [ -e "$prog" ] && ! grep -q "atlas-sre: programa do terminal" "$prog" 2>/dev/null; }; then echo "já existe $prog, que não é do Atlas" >&2; return 1; fi
  mkdir -p "$3"
  aspas() { printf "'%s'" "$(printf %s "$1" | sed "s/'/'\\\\''/g")"; }
  printf '#!/bin/sh\n# atlas-sre: programa do terminal (gerado pelo instalar.sh)\nexec %s %s "$@"\n' "$(aspas "$1")" "$(aspas "$2/src/cli/atlas.ts")" > "$prog"
  chmod 755 "$prog"
  echo "$prog"
}

# Cria ou confere o banco e os serviços do pacote $1 e o deixa no ar com o código desta pasta.
pacote_no_ar() {
  rm -f "$CFG/provisionar-$1.json"
  systemctl --user start "atlas-provisionar@$1" 2>/dev/null || true   # se falhar, o motivo está no arquivo de estado
  esperar_provisionamento "$1" || falha "o pacote $1 não ficou pronto." "Veja: journalctl --user -u atlas-provisionar@$1"
  systemctl --user restart "atlas-core@$1" "atlas-web@$1" || falha "os serviços do pacote $1 não reiniciaram." "Veja: journalctl --user -u atlas-core@$1"
}

passo "Entrada (o endereço único, com login)"
rm -f "$CFG/provisionar-entrada.json"
systemctl --user start atlas-provisionar@entrada 2>/dev/null || true   # se falhar, o motivo está no arquivo de estado
esperar_provisionamento entrada || falha "o banco da entrada não ficou pronto." "Veja: journalctl --user -u atlas-provisionar@entrada"
systemctl --user enable --now atlas-entrada >/dev/null 2>&1
ok "no ar."

passo "Pacote Atlas (a sala de controle, onde você conversa com o agente do Atlas)"
"$NODE" src/casa.ts >/dev/null || falha "não consegui criar o pacote Atlas."
pacote_no_ar atlas
for ID in $(pacotes_ligados); do
  [ "$ID" = atlas ] && continue
  pacote_no_ar "$ID"; ok "pacote $ID atualizado."
done
systemctl --user restart atlas-entrada
ok "no ar."

passo "Comando atlas (para uma LLM no terminal usar o Atlas com a sua conta)"
if PROG=$(instalar_programa "$NODE" "$RAIZ" "$HOME/.local/bin"); then ok "$PROG criado. Para conectar um terminal: $(basename "$PROG") conectar"
else ok "aviso: não consegui criar o comando atlas em ~/.local/bin; o resto do Atlas funciona. Para conectar um terminal, rode: \"$NODE\" \"$RAIZ/src/cli/atlas.ts\" conectar"; fi

# ---------------------------------------------------------------------------------------------
i=0; until curl -fs http://localhost:8780/entrada/estado >/dev/null 2>&1 || [ $i -ge 30 ]; do sleep 1; i=$((i + 1)); done
printf '\n\033[1;32mPronto. Abra http://localhost:8780\033[0m\n'
if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open >/dev/null 2>&1; then xdg-open http://localhost:8780 >/dev/null 2>&1 || true; fi
