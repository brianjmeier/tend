#!/bin/bash
# Restart the proof daemon on the same world from $DAEMON_REPO: TERM, wait for exit, start again.
source "$(dirname "$0")/env.sh"
P=$(cat "$TEND_RUN/daemon.pid"); kill -TERM "$P" 2>/dev/null; for i in $(seq 1 60); do kill -0 "$P" 2>/dev/null || break; sleep 0.5; done
TEND_REPO="${DAEMON_REPO:?set DAEMON_REPO}" bash "$KIT/start-daemon.sh"
rpc gateway.configure '{"enabled":true}'; echo
