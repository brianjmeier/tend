#!/bin/bash
# AG-04 proof world: #307's tour kit (k7), one Chats context, state in $SP/g4. The daemon runs from $DAEMON_REPO
# (the base worktree for "before", the AG-04 worktree for "after"); the UI is served from the AG-04 worktree.
set -e
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad; K=$SP/a4k
export TEND_RUN=$SP/g4 TEND_MOBILE_DIST=/home/user/wt-ag04/apps/mobile/web/dist TEND_GATEWAY_BIND=127.0.0.1
mkdir -p $TEND_RUN/work
cd /home/user/wt-ag04 && TEND_REPO=/home/user/wt-ag04 /root/.bun142/bin/bun $K/setup-world.ts
C=$TEND_RUN/home/.config/tend/contexts; mkdir -p $C/chats; cp $K/contexts/chats/* $C/chats/
TEND_REPO=${DAEMON_REPO:?} bash $K/start-daemon.sh
(TEND_REPO=/home/user/wt-ag04 TEND_LIVE_SOCKET=$TEND_RUN/state/tend.sock setsid /opt/node22/bin/node $K/live-harness.mjs 5241 > $TEND_RUN/harness.log 2>&1 &); sleep 3; pgrep -f "$K/live-harness.mjs 5241" > $TEND_RUN/harness.pid
curl -s --unix-socket $TEND_RUN/state/tend.sock -XPOST -H 'content-type: application/json' -d '{"enabled":true}' http://tend.local/v1/rpc/gateway.configure; echo
echo "world up at $TEND_RUN"
