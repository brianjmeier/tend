KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOUR="$(cd "$KIT/../../2026-09-23-307-rulings/tour" && pwd)"
REPO="${REPO:-$(git -C "$KIT" rev-parse --show-toplevel)}"
: "${AG03_RUN:?set AG03_RUN to an absolute directory for the proof world}"
case "$AG03_RUN" in /*) ;; *) echo "AG03_RUN must be absolute" >&2; exit 1;; esac
BUN="${BUN:-/root/.bun142/bin/bun}"; NODE="${NODE:-/opt/node22/bin/node}"
export BUN TEND_RUN="$AG03_RUN" TEND_REPO="$REPO" TEND_MOBILE_DIST="${TEND_MOBILE_DIST:-$REPO/apps/mobile/web/dist}" TEND_GATEWAY_BIND=127.0.0.1
SOCK="$TEND_RUN/state/tend.sock"
PORT="${PORT:-5243}"
rpc() { curl -s --unix-socket "$SOCK" -XPOST -H 'content-type: application/json' -d "$2" "http://tend.local/v1/rpc/$1"; }
