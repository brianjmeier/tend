#!/bin/bash
# Restart the tour daemon (same world): TERM, wait for exit, start again.
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad
export TEND_RUN=${TEND_RUN:-$SP/r8} TEND_REPO=${TEND_REPO:-/home/user/wt-307} TEND_MOBILE_DIST=${TEND_KIT:-$SP/k7}/mobile-dist TEND_GATEWAY_BIND=127.0.0.1
P=$(cat $TEND_RUN/daemon.pid); kill -TERM $P 2>/dev/null; for i in $(seq 1 60); do kill -0 $P 2>/dev/null || break; sleep 0.5; done
bash ${TEND_KIT:-$SP/k7}/start-daemon.sh
curl -s --unix-socket $TEND_RUN/state/tend.sock -XPOST -H 'content-type: application/json' -d '{"enabled":true}' http://tend.local/v1/rpc/gateway.configure > /dev/null
