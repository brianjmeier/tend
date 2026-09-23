#!/bin/bash
# Restart the proof daemon on the same world from $DAEMON_REPO: TERM, wait for exit, start again.
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad; K=$SP/a4k
export TEND_RUN=$SP/g4 TEND_MOBILE_DIST=/home/user/wt-ag04/apps/mobile/web/dist TEND_GATEWAY_BIND=127.0.0.1
P=$(cat $TEND_RUN/daemon.pid); kill -TERM $P 2>/dev/null; for i in $(seq 1 60); do kill -0 $P 2>/dev/null || break; sleep 0.5; done
TEND_REPO=${DAEMON_REPO:?} bash $K/start-daemon.sh
curl -s --unix-socket $TEND_RUN/state/tend.sock -XPOST -H 'content-type: application/json' -d '{"enabled":true}' http://tend.local/v1/rpc/gateway.configure; echo
