# Sourced by every kit script: where the kit, #307's tour driver and the proof world are.
#   AG04_RUN     (required) absolute directory for the proof world's state; created by world.sh
#   UI_REPO      the checkout the UI, the program stand-ins and the driver run from (default: this checkout)
#   DAEMON_REPO  the checkout the daemon runs from: the base branch for "before", this branch for "after"
#   BUN, NODE    bun 1.4.2 and node 22 (defaults: /root/.bun142/bin/bun, /opt/node22/bin/node)
KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOUR="$(cd "$KIT/../../2026-09-23-307-rulings/tour" && pwd)"
UI_REPO="${UI_REPO:-$(git -C "$KIT" rev-parse --show-toplevel)}"
: "${AG04_RUN:?set AG04_RUN to an absolute directory for the proof world}"
case "$AG04_RUN" in /*) ;; *) echo "AG04_RUN must be absolute" >&2; exit 1;; esac
BUN="${BUN:-/root/.bun142/bin/bun}"; NODE="${NODE:-/opt/node22/bin/node}"
export BUN TEND_RUN="$AG04_RUN" TEND_MOBILE_DIST="${TEND_MOBILE_DIST:-$UI_REPO/apps/mobile/web/dist}" TEND_GATEWAY_BIND=127.0.0.1
SOCK="$TEND_RUN/state/tend.sock"
rpc() { curl -s --unix-socket "$SOCK" -XPOST -H 'content-type: application/json' -d "$2" "http://tend.local/v1/rpc/$1"; }
