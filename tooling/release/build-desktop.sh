#!/bin/bash
set -euo pipefail
: "${RUNNER_TEMP:?}"
log=$(mktemp "$RUNNER_TEMP/tend-build.XXXXXXXX")
if bun run build > "$log"; then
  tail -n 1 "$log"
else
  status=$?
  tail -c 2048 "$log" >&2
  exit "$status"
fi
