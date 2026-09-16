#!/usr/bin/env bash
# The relay on a machine of your own — a LAN box, a home server, a Tailscale
# node — plain http on port 7430, every interface:
#   apps/relay/run-local.sh                                  → ws://<lan address>:7430/hosts
#   TEND_RELAY_ADDRESS="$(tailscale ip -4)" apps/relay/run-local.sh   → the tailnet
#   PORT=8080 apps/relay/run-local.sh                        → another port
# Paste the printed /hosts URL into Settings › Connections (or, for a developer,
# TEND_RELAY_URL=… in the daemon's environment or <state directory>/relay.url).
# The phone dials the same relay's sealed pipe; there is no browser page.
# The pairing key path wants https, so a plain ws:// relay pairs over a
# private network only; put your own TLS in front for a public one.
set -euo pipefail
cd "$(dirname "$0")"
first_address() {
  ipconfig getifaddr en0 2>/dev/null && return          # macOS
  hostname -I 2>/dev/null | awk '{ print $1 }' | grep . && return   # Linux
  echo 127.0.0.1
}
address="${TEND_RELAY_ADDRESS:-$(first_address)}"
port="${PORT:-7430}"
export PORT="$port"
export TEND_RELAY_BIND="${TEND_RELAY_BIND:-0.0.0.0}"
export TEND_RELAY_PUBLIC_URL="${TEND_RELAY_PUBLIC_URL:-http://$address:$port}"
echo "[tend relay] paste into Settings › Connections: ws://$address:$port/hosts" >&2
exec bun run relay-entry.ts
