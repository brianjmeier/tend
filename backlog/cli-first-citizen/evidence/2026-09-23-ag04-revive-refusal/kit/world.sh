#!/bin/bash
# AG-04 proof world, built with this kit (#307's tour kit): one Chats context — #307's tour context with its work
# directory moved into this world — state in $AG04_RUN. The daemon runs from $DAEMON_REPO (the base branch's checkout
# for "before", this branch's for "after"); the UI and the program stand-ins run from $UI_REPO.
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
