#!/bin/bash
# Seed section 11's conversations over the daemon's RPC (setup only; every surface is then driven in the UI).
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad
S=${TEND_RUN:-$SP/r9}/state/tend.sock
rpc(){ curl -s --unix-socket $S -XPOST -H 'content-type: application/json' -d "$2" http://tend.local/v1/rpc/$1; }
conv(){ # action name messages...  (the action is the context's own New conversation)
  local action=$1 name=$2; shift 2
  local id=$(rpc actions.$action '{}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
  rpc sessions.rename "{\"id\":\"$id\",\"displayName\":\"$name\"}" >/dev/null; sleep 2
  for m in "$@"; do echo "  prompt: $(rpc sessions.prompt "{\"id\":\"$id\",\"message\":\"$m\"}")"; sleep 2.5; done
  echo "$name $action $id"
}
# Claude desk's agent is claudeCode({ model: "sonnet", effort: "high" }).
conv claude-desk.new-conversation "Claude line" "hello from the tour"
conv claude-desk.new-conversation "Claude revive" "remember this before the restart"
# Chats' agent is pi; one branch conversation per frame.
for n in 1 2 3 4; do conv chats.new-conversation "Fork tour $n" "first question" "second question" "third question"; done
