#!/usr/bin/env bash
# Atlas SRE: one-line install.
#
#   curl -fsSL https://atlas.postbridges.io/install.sh | bash
#
# Want to read it first? curl -fsSL https://atlas.postbridges.io/install.sh | less
#
# What it does: clones the Atlas SRE repository into ~/atlas-sre (or updates it,
# if it is already there) and runs its installer, ./instalar.sh. Everything the
# installer does is described at https://atlas.postbridges.io/docs/install/.
#
# Options, as environment variables (put them before "bash", e.g. "| ATLAS_DIR=~/src/atlas bash"):
#   ATLAS_DIR   where to keep the code (default: ~/atlas-sre)
#   ATLAS_REF   branch or tag for a NEW clone (default: main). When the folder
#               already exists, it is updated on its current branch instead.
set -euo pipefail

# Everything runs inside main, called on the last line: if the download stops
# halfway, bash never runs a partial script.
main() {
  local repo="https://github.com/fmirandatech/atlas-sre.git"
  local dir="${ATLAS_DIR:-$HOME/atlas-sre}"
  local ref="${ATLAS_REF:-main}"

  say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
  die() { printf '\033[31mAtlas SRE: %s\033[0m\n' "$*" >&2; exit 1; }

  [ "$(uname -s)" = Linux ] || die "it runs on Linux with systemd for now. See https://atlas.postbridges.io/docs/install/"
  command -v git >/dev/null 2>&1 || die "git is missing. Install it (apt install git, dnf install git or pacman -S git) and run this again."

  if [ -d "$dir/.git" ]; then
    local origin
    origin=$(git -C "$dir" remote get-url origin 2>/dev/null || true)
    # Accepts HTTPS and SSH remotes of the official repository. The match is
    # case-sensitive: a remote typed with other capitals is refused.
    case "$origin" in
      *github.com/fmirandatech/atlas-sre|*github.com/fmirandatech/atlas-sre.git) ;;
      git@github.com:fmirandatech/atlas-sre|git@github.com:fmirandatech/atlas-sre.git) ;;
      *) die "$dir is a git repository, but not Atlas SRE. Choose another folder with ATLAS_DIR." ;;
    esac
    local branch
    branch=$(git -C "$dir" rev-parse --abbrev-ref HEAD 2>/dev/null || echo "?")
    [ "$branch" = HEAD ] && branch="detached"
    say "Updating Atlas SRE in $dir (branch $branch)"
    git -C "$dir" pull --ff-only || die "could not update $dir (local changes?). Fix it there and run this again."
  elif [ -e "$dir" ]; then
    die "$dir already exists and is not an Atlas SRE checkout. Choose another folder with ATLAS_DIR."
  else
    say "Downloading Atlas SRE into $dir"
    git clone --quiet --branch "$ref" "$repo" "$dir"
  fi

  cd "$dir"
  say "Running the installer (it asks for sudo once, for Postgres and the services)"
  # The script itself arrives through a pipe, so the installer reads the keyboard.
  if { : </dev/tty; } 2>/dev/null; then
    exec ./instalar.sh "$@" </dev/tty
  else
    exec ./instalar.sh "$@"
  fi
}

main "$@"
