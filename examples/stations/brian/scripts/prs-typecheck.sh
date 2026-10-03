#!/bin/sh
set -eu
tree=$(cd -- "$(dirname -- "$0")/.." && pwd)
tend_repo=${TEND_REPO:-$HOME/dev/tend}
(cd -- "$tend_repo" && bun run install-types "$tree")
(cd -- "$tree" && bun run scripts/install-runtime-types.ts "$tree" "$tend_repo")
exec "$tend_repo/node_modules/.bin/tsc" --noEmit -p "$tree/tsconfig.json"
