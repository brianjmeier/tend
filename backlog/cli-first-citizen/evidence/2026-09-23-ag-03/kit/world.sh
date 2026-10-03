#!/bin/bash
set -e
source "$(dirname "$0")/env.sh"
mkdir -p "$TEND_RUN/work"
(cd "$REPO" && "$BUN" "$KIT/setup-world.ts")
C="$TEND_RUN/home/.config/tend/contexts/chats"; mkdir -p "$C"
cp "$TOUR/contexts/chats/fake-agent.ts" "$KIT/contexts/chats/tend.view.tsx" "$C/"
sed "s#@WORK@#$TEND_RUN/work#" "$KIT/contexts/chats/tend.context.ts" > "$C/tend.context.ts"
python3 - "$TEND_RUN/home/.config/tend/contexts/workers/settings.json" <<'PY'
import json,sys
p=sys.argv[1]; s=json.load(open(p)); s["program"]="claude-code"; json.dump(s,open(p,"w"),indent=2)
PY
if [ -n "${PHONE_PORT:-}" ] && [ ! -e "$TEND_RUN/state/gateway.json" ]; then
  mkdir -p "$TEND_RUN/state"; chmod 700 "$TEND_RUN/state"
  printf '{"enabled":false,"port":%s,"devices":[]}\n' "$PHONE_PORT" > "$TEND_RUN/state/gateway.json"; chmod 600 "$TEND_RUN/state/gateway.json"
fi
bash "$KIT/start-daemon.sh"
(TEND_LIVE_SOCKET="$SOCK" setsid "$NODE" "$KIT/live-harness.mjs" "$PORT" > "$TEND_RUN/harness.log" 2>&1 &); sleep 3
pgrep -f "$KIT/live-harness.mjs $PORT" > "$TEND_RUN/harness.pid"
rpc gateway.configure '{"enabled":true}'; echo
echo "world up at $TEND_RUN"
