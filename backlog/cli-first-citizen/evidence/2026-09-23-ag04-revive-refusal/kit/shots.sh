#!/bin/bash
# Run a tour step through #307's driver (drv7.mjs) in all four frames, or the ones ONLY names ("desktop light,phone dark").
# Usage: shots.sh <before|after> [steps.mjs]  — steps default to #307's section-08 step, tour6.mjs.
# Shots land in ${AG04_SHOTS:-$AG04_RUN/shots}/<before|after>/<frame>-<scheme>/. VIDEO_NAME names the desktop-light video.
source "$(dirname "$0")/env.sh"
WHEN=${1:?usage: shots.sh <before|after> [steps.mjs]}; STEPS="$(realpath "${2:-$TOUR/tour6.mjs}")"
O="${AG04_SHOTS:-$AG04_RUN/shots}/$WHEN"
code=$(rpc devices.pair '{}' | python3 -c 'import json,sys;d=json.load(sys.stdin);c=d["code"];print(c["code"] if isinstance(c,dict) else c)')
if [ -n "${ONLY:-}" ]; then IFS=, read -ra FRAMES <<< "$ONLY"; else FRAMES=("desktop light" "desktop dark" "phone light" "phone dark"); fi
for fs in "${FRAMES[@]}"; do
  set -- $fs; f=$1; s=$2; extra=()
  [ "$f-$s" = desktop-light ] && extra=(VIDEO=1 VIDEO_NAME="${VIDEO_NAME:-desktop-light-08-opencode-revive-refused}")
  [ "$f" = phone ] && [ ! -d "$O/phone-profile" ] && extra=(PAIR_CODE="$code")
  echo "=== $WHEN $f-$s"
  env TEND_REPO="$UI_REPO" TEND_URL=http://127.0.0.1:5241/live.html PHONE_URL=http://127.0.0.1:7420/ \
    PROFILE="$O/phone-profile" FRAME=$f SCHEME=$s "${extra[@]}" timeout 300 "$NODE" "$TOUR/drv7.mjs" "$O/$f-$s" "$STEPS" 2>&1 | grep -v '^shot' | tail -8
done
