#!/usr/bin/env bash
# Every commit of a pull request follows "type(area): what changed" (Conventional Commits).
#   check-commits.sh <base> <head>
set -euo pipefail
pattern='^(feat|fix|docs|refactor|perf|test|build|ci|chore|style|revert)(\([^()]+\))?!?: [^ ].*'
subjects=$(git log --no-merges --format='%h %s' "$1..$2")
[ -n "$subjects" ] || { echo "no commits to check"; exit 0; }
bad=0
while read -r hash subject; do
  if [[ ! $subject =~ $pattern ]]; then printf 'not "type(area): what changed": %s %s\n' "$hash" "$subject"; bad=1; fi
done <<< "$subjects"
[ $bad = 0 ] && echo "commit messages ok"
exit $bad
