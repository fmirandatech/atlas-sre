#!/usr/bin/env bash
# Signs a published release with the maintainer's release key and attaches the signature to it.
# Run it on the maintainer's machine, never in the CI.
#   sign-release.sh <tag> <private key>            writes the two files and uploads them
#   sign-release.sh <tag> <private key> --local    only writes them, in the current folder
set -euo pipefail
[ $# -ge 2 ] || { echo "usage: sign-release.sh <tag> <private key> [--local]" >&2; exit 2; }
tag=$1 key=$2 mode=${3:-}
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$ ]] || { echo "not a version tag: $tag" >&2; exit 2; }
[ -f "$key" ] || { echo "no key at $key" >&2; exit 2; }
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
[ "$mode" = --local ] || git -C "$root" fetch --quiet origin "refs/tags/$tag:refs/tags/$tag"
commit=$(git -C "$root" rev-parse --verify --quiet "refs/tags/$tag^{commit}") || { echo "no tag $tag" >&2; exit 1; }
# The signature covers the content, not only the name: a tag that is moved later no longer matches.
content=$(git -C "$root" archive --format=tar "$commit" | sha256sum | cut -d' ' -f1)
file="atlas-sre-$tag.txt"
printf 'version: %s\ncommit: %s\nsha256 of git archive (tar): %s\n' "$tag" "$commit" "$content" > "$file"
cat "$file"
rm -f "$file.sig"
ssh-keygen -Y sign -f "$key" -n atlas-release "$file"
[ "$mode" = --local ] || gh release upload "$tag" "$file" "$file.sig" --repo fmirandatech/atlas-sre
