#!/bin/bash
set -euo pipefail

usage="usage: bash tooling/release/nixpkgs.sh prepare|submit (env OUT, FORK; submit also GH_TOKEN, RUN_URL)"
here=$(cd "$(dirname "$0")/../.." && pwd)
package=pkgs/by-name/te/tend
upstream=https://github.com/NixOS/nixpkgs
releases=https://github.com/brianjmeier/tend/releases/tag

refuse() { printf 'nixpkgs refused: %s\n' "$*" >&2; exit 2; }
[[ $# -eq 1 ]] || refuse "$usage"
out=${OUT:?} fork=${FORK:?}
remote=https://github.com/$fork
export GIT_TERMINAL_PROMPT=0
work=$(mktemp -d "${RUNNER_TEMP:-/tmp}/nixpkgs.XXXXXXXX")

fork_head() { git ls-remote "$remote" "refs/heads/$1" | cut -f1; }

clone() {
  git clone --quiet --depth 1 --branch master "$upstream" "$work"
  cd "$work"
  git config user.name "Brian Meier"
  git config user.email 129860790+brianjmeier@users.noreply.github.com
}

add_maintainer() {
  local list=maintainers/maintainer-list.nix
  if grep -q '^  brianjmeier = {$' "$list"; then return; fi
  entry=$(sed 's/^/  /; 1s/{/brianjmeier = {/; $s/}/};/' "$here/nix/maintainer.nix") LC_ALL=C awk '
    !placed && /^  [a-zA-Z_][a-zA-Z0-9_-]* = \{$/ && tolower($1) > "brianjmeier" { print ENVIRON["entry"]; placed = 1 }
    { print }
    END { exit !placed }' "$list" >"$list.next" || refuse "no place for brianjmeier in $list"
  mv "$list.next" "$list"
  git commit --quiet -m "maintainers: add brianjmeier" -- "$list"
}

prepare() {
  clone
  local base was version
  version=$(jq -er .version "$here/nix/release.json")
  base=$(git rev-parse HEAD)
  mkdir -p "$out"
  if [[ -f "$package/release.json" ]]; then
    was=$(jq -er .version "$package/release.json")
    if [[ "$(printf '%s\n' "$was" "$version" | sort -V | tail -1)" == "$was" ]]; then
      echo none >"$out/kind"
      echo "nixpkgs already has Tend $was."
      return
    fi
    cp "$here/nix/release.json" "$package/release.json"
    git commit --quiet -m "tend: $was -> $version" -- "$package"
    echo update >"$out/kind"
  else
    local submitted
    submitted=$(fork_head tend-init) || refuse "$remote cannot be read. Fork NixOS/nixpkgs there first"
    if [[ -n "$submitted" ]]; then
      echo none >"$out/kind"
      echo "The first submission is already on $remote as tend-init."
      return
    fi
    add_maintainer
    mkdir -p "$package"
    cp "$here"/nix/{package.nix,release.json,update.sh} "$package/"
    git add "$package"
    git commit --quiet -m "tend: init at $version" -m "Assisted-by: Claude Code (Claude Opus 5.6)"
    echo init >"$out/kind"
  fi
  git format-patch --quiet --stdout "$base" >"$out/nixpkgs.patch"
  nix-build --no-out-link -A tend
}

submit() {
  : "${GH_TOKEN:?}" "${RUN_URL:?}"
  local kind title branch held
  kind=$(<"$out/kind")
  [[ "$kind" == init || "$kind" == update ]] || refuse "there is nothing to submit"
  branch=tend-$kind
  clone
  git am --quiet "$out/nixpkgs.patch"
  gh auth setup-git
  gh repo sync "$fork" --branch master
  if [[ "$kind" == init ]]; then
    git push --quiet "$remote" "HEAD:refs/heads/$branch"
    # nixpkgs asks for a new package's description in its author's own words.
    echo "Describe and open the first pull request: https://github.com/NixOS/nixpkgs/compare/master...${fork%%/*}:$branch?expand=1"
    return
  fi
  held=$(fork_head "$branch")
  git push --quiet --force-with-lease="refs/heads/$branch:$held" "$remote" "HEAD:refs/heads/$branch"
  local body open
  title=$(git log -1 --format=%s)
  body=$(printf '%s\n' "Changelog: $releases/v${title##* }" "" "Prepared by: $RUN_URL")
  open=$(gh pr list --repo NixOS/nixpkgs --head "$branch" --author "${fork%%/*}" --state open --json number --jq '.[0].number // empty')
  if [[ -n "$open" ]]; then
    gh pr edit "$open" --repo NixOS/nixpkgs --title "$title" --body "$body"
  else
    gh pr create --repo NixOS/nixpkgs --base master --head "${fork%%/*}:$branch" --title "$title" --body "$body"
  fi
}

case "$1" in
  prepare) prepare ;;
  submit) submit ;;
  *) refuse "$usage" ;;
esac
