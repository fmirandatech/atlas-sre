#!/bin/sh
# Atlas: cria a conta de administrador pelo terminal (pergunta o nome e a senha).
#   ./criar-admin.sh
# Para quando a tela não cria a primeira conta: o Atlas atrás de um proxy ou num servidor. Usa o Node que o
# instalador pôs pelo mise; sem ele, o node do PATH. Funciona chamado de qualquer pasta.
set -eu
cd "$(dirname "$0")"
PATH="$HOME/.local/bin:$PATH"   # a mesma ordem do instalar.sh
NODE=$(mise where node@24 2>/dev/null || true)/bin/node
[ -x "$NODE" ] || NODE=$(command -v node 2>/dev/null || true)
[ -n "$NODE" ] || { echo "Não achei o Node. Rode ./instalar.sh primeiro." >&2; exit 1; }
exec "$NODE" src/entrada/admin.ts
