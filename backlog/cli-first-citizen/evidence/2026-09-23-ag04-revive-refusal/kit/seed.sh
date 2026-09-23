#!/bin/bash
# Seed the OpenCode conversation over the daemon's RPC, as #307's tour seed.sh does (setup only).
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad
S=$SP/g4/state/tend.sock
rpc(){ curl -s --unix-socket $S -XPOST -H 'content-type: application/json' -d "$2" http://tend.local/v1/rpc/$1; }
id=$(rpc actions.chats.new-conversation '{}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
rpc sessions.rename "{\"id\":\"$id\",\"displayName\":\"OpenCode revive\"}" >/dev/null; sleep 2
echo "  switch: $(rpc sessions.configure "{\"id\":\"$id\",\"setting\":\"program\",\"value\":\"opencode\"}")"; sleep 3
echo "  prompt: $(rpc sessions.prompt "{\"id\":\"$id\",\"message\":\"remember this\"}")"; sleep 3
echo "OpenCode revive $id"
