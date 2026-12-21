#!/bin/bash
set -euo pipefail
: "${CURRENT:?}" "${VERSION:?}" "${TARGET:?}" "${RUNNER_TEMP:?}"
bun tooling/release/check-transport.ts
root=$RUNNER_TEMP/$TARGET
linked_log=$(mktemp "$RUNNER_TEMP/tend-linked-desktop.XXXXXXXX")
trap 'rm -f "$linked_log"' EXIT
bun tooling/release/linked-upgrade.ts "$root/old" "$root/new" --transport ssh >"$linked_log" 2>&1 &
linked_pid=$!
invoke=(python3 tooling/release/desktop-upgrade.py "$root/old" "$root/new" "$CURRENT" "$VERSION" "$root/driver")
desktop_status=0
if [[ "$TARGET" == macos-arm64 ]]; then
  "${invoke[@]}" || desktop_status=$?
else
  dbus-run-session -- xvfb-run -a "${invoke[@]}" || desktop_status=$?
fi
linked_status=0
wait "$linked_pid" || linked_status=$?
cat "$linked_log"
if (( desktop_status != 0 )); then exit "$desktop_status"; fi
if (( linked_status != 0 )); then exit "$linked_status"; fi
