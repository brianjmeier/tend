#!/bin/bash
source "$(dirname "$0")/env.sh"
STEPS="$(realpath "${1:?usage: shots.sh <steps.mjs>}")"
O="${AG03_SHOTS:-$AG03_RUN/shots}"
code=$(rpc devices.pair '{}' | python3 -c 'import json,sys;d=json.load(sys.stdin);c=d["code"];print(c["code"] if isinstance(c,dict) else c)')
if [ -n "${ONLY:-}" ]; then IFS=, read -ra FRAMES <<< "$ONLY"; else FRAMES=("desktop light" "desktop dark" "phone light" "phone dark"); fi
for fs in "${FRAMES[@]}"; do
  set -- $fs; f=$1; s=$2; extra=()
  [ "$s" = light ] && [ -n "${VIDEO_NAME:-}" ] && extra=(VIDEO=1 VIDEO_NAME="$f-light-$VIDEO_NAME")
  [ "$f" = phone ] && [ ! -d "$O/phone-profile" ] && extra+=(PAIR_CODE="$code")
  echo "=== $f-$s"
  env TEND_REPO="$REPO" TEND_URL="http://127.0.0.1:$PORT/live.html" PHONE_URL="http://127.0.0.1:${PHONE_PORT:-7420}/" RPC_URL="http://127.0.0.1:$PORT" \
    PROFILE="$O/phone-profile" FRAME=$f SCHEME=$s "${extra[@]}" timeout 420 "$NODE" "$TOUR/drv7.mjs" "$O/$f-$s" "$STEPS" 2>&1 | grep -v '^shot' | tail -12
done
