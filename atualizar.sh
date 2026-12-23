#!/bin/sh
# Atlas: atualiza para a versão publicada mais nova, com backup e volta automática. Pergunta antes; não usa sudo.
#   ./atualizar.sh [--quando-terminarem]
# Só instala uma versão assinada. Usa o Node que o instalador pôs pelo mise; sem ele, o node do PATH.
# Funciona chamado de qualquer pasta.
set -eu
cd "$(dirname "$0")"
PATH="$HOME/.local/bin:$PATH"   # a mesma ordem do instalar.sh
NODE=$(mise where node@24 2>/dev/null || true)/bin/node
[ -x "$NODE" ] || NODE=$(command -v node 2>/dev/null || true)
[ -n "$NODE" ] || { echo "Não achei o Node. Rode ./instalar.sh primeiro." >&2; exit 1; }
exec "$NODE" src/atualizar/pedir.ts "$@"
