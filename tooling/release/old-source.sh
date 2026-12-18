#!/bin/bash
set -euo pipefail
: "${RUNNER_TEMP:?}" "${BASELINE:?}"
[[ "$BASELINE" =~ ^[a-f0-9]{40}$ ]] || exit 1
previous="$RUNNER_TEMP/current"
git clone --quiet --local --no-checkout . "$previous"
git -C "$previous" checkout --quiet --detach "$BASELINE"
(cd "$previous" && bun install --frozen-lockfile)
