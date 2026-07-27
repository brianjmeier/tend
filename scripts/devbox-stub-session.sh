#!/usr/bin/env bash
#
# The codex substitute for the containerized devbox.
#
# codex cannot run on the stand-in: its auth is Brian's personal subscription
# and the kit's rule is that it never copies credentials. So the checklist's
# session lines are driven by this instead — a deterministic program that
# exercises the two agent rails a real session would, and nothing else:
#
#   1. TEND_AGENT_CAPABILITY_FILE → {socketPath, token} → Bearer
#      POST /v1/agent/sessions/manage {"action":"set-status", …}
#   2. POST /v1/agent/artifacts {"action":"create","artifactId":"board", …}
#      — the rail the pi `board_update` tool writes on, carrying the document in
#      board.json beside this file, which is pr-medics' own fleet board compiled
#      by src/board.ts (see scripts/devbox-board-fixture.ts).
#
# It then idles, because a session program that exits is a session the canvas
# calls finished — and the board's session-ref has to resolve to something live.
#
# Installed at ~/.tend/bin/codex on purpose: the codex-smoke context prefers
# that exact path and needs no edit to pick this up.

set -uo pipefail

CAPABILITY="${TEND_AGENT_CAPABILITY_FILE:-}"
BOARD_JSON="${TEND_STUB_BOARD_JSON:-$(dirname "$0")/board.json}"
IDLE_SECONDS="${TEND_STUB_IDLE_SECONDS:-3600}"

say_line() { printf '[stub] %s\n' "$1"; }

# One line of printable ASCII with nothing that could escape a JSON string —
# the same stripping rule the pr-medics medic uses, for the same reason.
sanitize() {
  LC_ALL=C printf '%s' "$1" \
    | LC_ALL=C tr -d '\\"' \
    | LC_ALL=C tr '\n\t\r' '   ' \
    | LC_ALL=C tr -cd '\040-\176' \
    | cut -c1-160
}

capability_field() {
  sed -n 's/.*"'"$1"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$CAPABILITY" \
    | head -n 1
}

if [ -z "$CAPABILITY" ] || [ ! -f "$CAPABILITY" ]; then
  say_line "TEND_AGENT_CAPABILITY_FILE is absent — the execution target minted no capability."
  say_line "That is the phase-5 failure this stub exists to make visible. Idling anyway."
  sleep "$IDLE_SECONDS"
  exit 0
fi

SOCKET="$(capability_field socketPath)"
TOKEN="$(capability_field token)"
say_line "capability file: $CAPABILITY"
say_line "socket: $SOCKET"

# Prints the response, and says so when the daemon REJECTED it. curl exits 0 on
# an HTTP error, so without asking for the status a 400 looks exactly like a
# 200 from in here: the pane would show a rejection body and no indication that
# anything went wrong. The checklist catches this from outside, but a human
# reading the pane is the other audience and deserves the same news.
post() {
  local body status
  body="$(curl --silent --show-error --max-time 10 \
    --unix-socket "$SOCKET" \
    --header "authorization: Bearer $TOKEN" \
    --header "content-type: application/json" \
    --data-binary @- \
    --write-out '\n%{http_code}' \
    "http://localhost$1")"
  status="${body##*$'\n'}"
  printf '%s\n' "${body%$'\n'*}"
  case "$status" in
    2*) ;;
    *) printf '[stub] the daemon REJECTED %s with HTTP %s\n' "$1" "$status" >&2 ;;
  esac
}

set_status() {
  local status
  status="$(sanitize "$1")"
  say_line "status: $status"
  printf '{"action":"set-status","status":"%s"}' "$status" \
    | post /v1/agent/sessions/manage
  printf '\n'
}

set_status "stub session waking up on $(hostname -s)"

# ── the board, on the same rail board_update uses ─────────────────────────────
if [ -f "$BOARD_JSON" ]; then
  say_line "posting the fleet board from $BOARD_JSON"
  {
    printf '{"action":"create","artifactId":"board","title":"Fleet","document":'
    cat "$BOARD_JSON"
    printf '}'
  } | post /v1/agent/artifacts
  printf '\n'
else
  say_line "no board.json beside this program — skipping the board rail"
fi

set_status "stub session idle on the test clone in $(pwd)"
say_line "idling for ${IDLE_SECONDS}s so the session stays live"
sleep "$IDLE_SECONDS"
