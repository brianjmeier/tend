#!/bin/sh
# Typecheck the whole tree against the surfaces the daemon actually serves.
#
# The tsconfig and types/ are install-station-types artifacts, regenerated
# whole from the Tend repo's own sources on every run (generation, not
# maintenance — there is no second copy of the truth to drift). The repo and
# its node_modules are required; override its location with TEND_REPO.
#
# Tests are executed by bun and are not covered here; the contract checks
# stations/ (and the shared lib the stations reach through their symlinks).
set -eu
tree=$(cd -- "$(dirname -- "$0")/.." && pwd)
tend_repo=${TEND_REPO:-$HOME/dev/tend}
(cd -- "$tend_repo" && bun run install-types "$tree")
(cd -- "$tree" && bun run scripts/install-runtime-types.ts "$tree" "$tend_repo")
exec "$tend_repo/node_modules/.bin/tsc" --noEmit -p "$tree/tsconfig.json"
