#!/bin/bash
source "$(dirname "$0")/env.sh"
id=$(rpc actions.chats.new-conversation '{}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["id"])')
rpc sessions.rename "{\"id\":\"$id\",\"displayName\":\"OpenCode revive\"}" >/dev/null; sleep 2
echo "  switch: $(rpc sessions.configure "{\"id\":\"$id\",\"setting\":\"program\",\"value\":\"opencode\"}")"; sleep 3
echo "  prompt: $(rpc sessions.prompt "{\"id\":\"$id\",\"message\":\"remember this\"}")"; sleep 3
echo "OpenCode revive $id"
