#!/bin/bash
# PR #307 visual tour: a fresh isolated world (sections 01–10: the kit k7, state r8; section 11: TEND_KIT=$SP/k8 TEND_RUN=$SP/r9, with the phone page rebuilt from ae9b7392), its daemon (from /home/user/wt-307), the live harness on :5207 and the phone gateway on :7420.
set -e
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad; K=${TEND_KIT:-$SP/k7}
export TEND_RUN=${TEND_RUN:-$SP/r8} TEND_REPO=/home/user/wt-307 TEND_MOBILE_DIST=$K/mobile-dist TEND_GATEWAY_BIND=127.0.0.1
mkdir -p $TEND_RUN/work
cd /home/user/wt-307 && /root/.bun142/bin/bun $K/setup-world.ts
C=$TEND_RUN/home/.config/tend/contexts
for c in chats claude-desk; do mkdir -p $C/$c; cp $K/contexts/$c/* $C/$c/; done
python3 - "$C/workers/settings.json" <<'PY'
import json,sys
p=sys.argv[1]; s=json.load(open(p)); s["program"]="claude-code"; json.dump(s,open(p,"w"),indent=2)
PY
cp $K/codex $TEND_RUN/bin/codex
bash $K/start-daemon.sh
(TEND_LIVE_SOCKET=$TEND_RUN/state/tend.sock setsid /opt/node22/bin/node $K/live-harness.mjs 5207 > $TEND_RUN/harness.log 2>&1 &); sleep 3; pgrep -f "$K/live-harness.mjs 5207" > $TEND_RUN/harness.pid
curl -s --unix-socket $TEND_RUN/state/tend.sock -XPOST -H 'content-type: application/json' -d '{"enabled":true}' http://tend.local/v1/rpc/gateway.configure > /dev/null
echo "world up at $TEND_RUN"
