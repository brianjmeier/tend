#!/usr/bin/env bash
# The relay on this machine, plain http, for development and proofs:
#   apps/relay/run-local.sh            → http://<lan address>:7430
# A daemon points at it with TEND_RELAY_URL=ws://<lan address>:7430/hosts
# (or the same in <state directory>/relay.url). Phones reach
# http://<lan address>:7430/h/<hostId>/ — http, so the secret path pairs
# (the key path wants https = the deployed relay).
set -euo pipefail
cd "$(dirname "$0")"
address="${TEND_RELAY_ADDRESS:-$(ipconfig getifaddr en0 2>/dev/null || echo 127.0.0.1)}"
port="${PORT:-7430}"
export PORT="$port"
export TEND_RELAY_BIND="${TEND_RELAY_BIND:-0.0.0.0}"
export TEND_RELAY_PUBLIC_URL="${TEND_RELAY_PUBLIC_URL:-http://$address:$port}"
exec bun run relay-entry.ts
