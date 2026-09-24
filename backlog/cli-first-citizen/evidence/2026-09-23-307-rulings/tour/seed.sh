#!/bin/bash
# Seed the tour's conversations over the daemon's RPC (setup only; every surface is then driven in the UI).
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad
S=${TEND_RUN:-$SP/r8}/state/tend.sock
rpc(){ curl -s --unix-socket $S -XPOST -H 'content-type: application/json' -d "$2" http://tend.local/v1/rpc/$1; }
conv(){ # name program messages...
  local name=$1 prog=$2; shift 2
  local id=$(rpc actions.chats.new-conversation '{}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
  rpc sessions.rename "{\"id\":\"$id\",\"displayName\":\"$name\"}" >/dev/null; sleep 2
  if [ "$prog" != pi ]; then echo "  switch: $(rpc sessions.configure "{\"id\":\"$id\",\"setting\":\"program\",\"value\":\"$prog\"}")"; sleep 3; fi
  for m in "$@"; do echo "  prompt: $(rpc sessions.prompt "{\"id\":\"$id\",\"message\":\"$m\"}")"; sleep 2.5; done
  echo "$name $prog $id"
}
conv "Pi chat" pi "hello from the tour"
conv "Claude chat" claude-code "hello from the tour"
conv "Codex chat" codex "hello from the tour"
conv "OpenCode chat" opencode "hello from the tour"
conv "Fake chat" fake-agent "hello from the tour"
conv "Acme chat" acme-agent "hello from the tour"
conv "Switch tour" pi "hello, pi"
conv "Branch tour" pi "first question" "second question" "third question"
conv "Asks: Claude Code" claude-code "hello"
conv "Asks: Codex" codex "hello"
conv "Move tour" pi "hello before the move"
conv "Move tour (phone)" pi "hello before the move"
conv "OpenCode revive" opencode "remember this"
