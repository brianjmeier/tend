#!/bin/bash
# Reload a context whose source changed in the world: host.reload with the pending fingerprint, over RPC (setup only).
source "$(dirname "$0")/env.sh"
CTX="${1:?usage: reload.sh <contextId>}"
TEND_SOCK="$SOCK" "$BUN" "$KIT/snapshot.mjs" > "$TEND_RUN/snapshot.json"
FP=$(python3 -c 'import json,sys; s=json.load(open(sys.argv[1])); c=[c for c in s["contexts"] if c["id"]==sys.argv[2]][0]; print(json.dumps({"view":c.get("view"),"pendingVersion":c.get("pendingVersion")}), file=sys.stderr); print((c.get("pendingVersion") or {}).get("fingerprint",""))' "$TEND_RUN/snapshot.json" "$CTX")
if [ -z "$FP" ]; then echo "nothing pending for $CTX"; exit 0; fi
rpc host.reload "{\"contextId\":\"$CTX\",\"expectedFingerprint\":\"$FP\"}"; echo
