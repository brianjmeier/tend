#!/bin/bash
# Run #307's section-08 tour step (tour6.mjs) in all four frames. Usage: shots.sh <before|after>
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad; K=$SP/a4k; WHEN=${1:?}
S=$SP/g4/state/tend.sock; O=$SP/g4-shots/$WHEN
code=$(curl -s --unix-socket $S -XPOST -H 'content-type: application/json' -d '{}' http://tend.local/v1/rpc/devices.pair | python3 -c 'import json,sys;d=json.load(sys.stdin);c=d["code"];print(c["code"] if isinstance(c,dict) else c)')
cd $K
if [ -n "${ONLY:-}" ]; then IFS=, read -ra FRAMES <<< "$ONLY"; else FRAMES=("desktop light" "desktop dark" "phone light" "phone dark"); fi
for fs in "${FRAMES[@]}"; do
  set -- $fs; f=$1; s=$2; extra=()
  [ "$f-$s" = desktop-light ] && extra=(VIDEO=1 VIDEO_NAME=desktop-light-08-opencode-revive-refused)
  [ "$f" = phone ] && [ ! -d $O/phone-profile ] && extra=(PAIR_CODE=$code)
  echo "=== $WHEN $f-$s"
  env TEND_REPO=/home/user/wt-ag04 TEND_URL=http://127.0.0.1:5241/live.html PHONE_URL=http://127.0.0.1:7420/ \
    PROFILE=$O/phone-profile FRAME=$f SCHEME=$s "${extra[@]}" timeout 300 /opt/node22/bin/node drv7.mjs $O/$f-$s $K/tour6.mjs 2>&1 | grep -v '^shot' | tail -8
done
