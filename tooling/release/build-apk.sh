#!/bin/bash
set -euo pipefail
umask 077
[[ $# == 1 && $1 =~ ^[1-9][0-9]{0,9}$ ]] || exit 2
log=$(mktemp "${TMPDIR:-/tmp}/tend-gradle.XXXXXXXX")
trap 'rm -f "$log"' EXIT

# Maven Central rate-limits shared runner addresses. Never retry the upgrade itself.
for delay in 20 60 0; do
  if bun apps/phone/src/android-beta.ts "$1" >"$log" 2>&1; then
    cat "$log"
    exit 0
  else
    status=$?
  fi
  if [[ $delay == 0 ]] || ! grep -Eq "Could not (GET|HEAD) 'https://repo[.]maven[.]apache[.]org/maven2/[^']+'[.] Received status code 429 from server" "$log"; then
    cat "$log" >&2
    exit "$status"
  fi
  echo "Maven Central throttled a dependency download. Retrying in $delay seconds." >&2
  sleep "$delay"
done
