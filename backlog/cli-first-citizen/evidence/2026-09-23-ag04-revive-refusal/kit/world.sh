#!/bin/bash
set -e
source "$(dirname "$0")/env.sh"
mkdir -p "$TEND_RUN/work"
(cd "$UI_REPO" && TEND_REPO="$UI_REPO" "$BUN" "$KIT/setup-world.ts")
C="$TEND_RUN/home/.config/tend/contexts/chats"; mkdir -p "$C"
cp "$TOUR/contexts/chats/fake-agent.ts" "$C/"
sed "s#^const WORK = .*#const WORK = \"$TEND_RUN/work\"#" "$TOUR/contexts/chats/tend.context.ts" > "$C/tend.context.ts"
TEND_REPO="${DAEMON_REPO:?set DAEMON_REPO}" bash "$KIT/start-daemon.sh"
(TEND_REPO="$UI_REPO" TEND_LIVE_SOCKET="$SOCK" setsid "$NODE" "$KIT/live-harness.mjs" 5241 > "$TEND_RUN/harness.log" 2>&1 &); sleep 3
pgrep -f "$KIT/live-harness.mjs 5241" > "$TEND_RUN/harness.pid"
rpc gateway.configure '{"enabled":true}'; echo
echo "world up at $TEND_RUN"
