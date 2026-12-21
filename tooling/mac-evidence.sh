#!/bin/bash
# Whether the maintainer's Mac already ran the macOS checks on the tree this run tests.
# Prints "true" or "false". Anything unclear is "false", so GitHub runs them itself.
set -euo pipefail
: "${GITHUB_REPOSITORY:?}" "${GITHUB_REPOSITORY_OWNER:?}" "${GITHUB_SHA:?}" "${HEAD_SHA:?}"

said() {
  gh api "repos/$GITHUB_REPOSITORY/commits/$HEAD_SHA/statuses?per_page=100" --jq '
    [.[] | select(.context == "local-mac" and .creator.login == env.GITHUB_REPOSITORY_OWNER)][0] // empty
    | "\(.state) \(.description)"'
}

tree=$(gh api "repos/$GITHUB_REPOSITORY/git/commits/$GITHUB_SHA" --jq .tree.sha) || { echo false; exit 0; }
[[ "$tree" =~ ^[0-9a-f]{40}$ ]] || { echo false; exit 0; }
while (( SECONDS < 900 )); do
  now=$(said) || { echo false; exit 0; }
  case "$now" in
    "success tree $tree") echo true; exit 0 ;;
    "pending tree $tree") echo "waiting for the Mac that is checking tree $tree" >&2; sleep 10 ;;
    *) echo false; exit 0 ;;
  esac
done
echo false
