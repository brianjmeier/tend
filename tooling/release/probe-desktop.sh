#!/bin/bash
set -euo pipefail
: "${CURRENT:?}" "${VERSION:?}" "${TARGET:?}" "${RUNNER_TEMP:?}"
bun tooling/release/check-transport.ts
root=$RUNNER_TEMP/$TARGET
invoke=(python3 tooling/release/desktop-upgrade.py "$root/old" "$root/new" "$CURRENT" "$VERSION" "$root/driver")
if [[ "$TARGET" == macos-arm64 ]]; then
  "${invoke[@]}"
else
  dbus-run-session -- xvfb-run -a "${invoke[@]}"
fi
bun tooling/release/linked-upgrade.ts "$root/old" "$root/old-requests.ts" "$root/new" --transport ssh
