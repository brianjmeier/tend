#!/bin/bash
set -euo pipefail
: "${RUNNER_TEMP:?}" "${BASELINE:?}" "${CURRENT:?}" "${VERSION:?}" "${REPIN:?}"
[[ "${GITHUB_ACTIONS:-}" == true && "$BASELINE" =~ ^[a-f0-9]{40}$ ]] || exit 1
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" ]] || exit 1
if [[ "${PUBLISHED:?}" == false ]]; then
  [[ "$CURRENT" == 0.1.77 && "$BASELINE" == "$(cat tooling/release/bootstrap.commit)" ]] || exit 1
else
  [[ "$PUBLISHED" == true && "$CURRENT" != 0.1.77 && "$(git rev-parse --verify "refs/tags/v$CURRENT^{commit}")" == "$BASELINE" ]] || exit 1
  git merge-base --is-ancestor "$BASELINE" "$GITHUB_SHA"
fi
previous="$RUNNER_TEMP/current"
git clone --quiet --local --no-checkout . "$previous"
git -C "$previous" checkout --quiet --detach "$BASELINE"
(cd "$previous" && bun install --frozen-lockfile)
bun install --frozen-lockfile
if [[ "$REPIN" == true ]]; then
  bun tooling/release/upgrade.ts rehearse "$VERSION"
  git -c user.name='Upgrade rehearsal' -c user.email='ci@tend.invalid' -c commit.gpgsign=false commit --quiet -m "CI only: exercise the next patch" -- packages/world/src/install.ts native/shell/Cargo.toml native/shell/Cargo.lock
fi
