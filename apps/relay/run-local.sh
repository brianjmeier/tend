#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
first_address() {
  ipconfig getifaddr en0 2>/dev/null && return
  hostname -I 2>/dev/null | awk '{ print $1 }' | grep . && return
  echo 127.0.0.1
}
address="${TEND_RELAY_ADDRESS:-$(first_address)}"
port="${PORT:-7430}"
export PORT="$port"
export TEND_RELAY_BIND="${TEND_RELAY_BIND:-0.0.0.0}"
export TEND_RELAY_PUBLIC_URL="${TEND_RELAY_PUBLIC_URL:-http://$address:$port}"
echo "[tend relay] paste into Settings › Connections: ws://$address:$port/hosts" >&2
exec bun run relay-entry.ts
