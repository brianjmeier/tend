#!/bin/bash
# Section 11 of the #307 tour: every frame, one after another.
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad; T=$SP/t8; cd $T
run() { # frame scheme tour [ENV=..]
  local frame=$1 scheme=$2 tour=$3; shift 3
  echo "=== $frame-$scheme $tour $*"
  env FRAME=$frame SCHEME=$scheme "$@" timeout 400 node drv7.mjs $T/out/$frame-$scheme $T/$tour.mjs 2>&1 | grep -v '^shot' | tail -14
}
n=0
for fs in ${FRAMES:-desktop-light desktop-dark phone-light phone-dark}; do
  f=${fs%-*}; s=${fs#*-}; case $fs in desktop-light) n=1;; desktop-dark) n=2;; phone-light) n=3;; phone-dark) n=4;; esac
  # The phone pairs once, with a fresh code (a code does not outlive a daemon restart); its profile keeps the pairing.
  P=(); if [ $f = phone ] && [ ! -d $T/out/phone-profile ]; then P=(PAIR_CODE=$(curl -s --unix-socket ${TEND_RUN:-$SP/r9}/state/tend.sock -XPOST -H 'content-type: application/json' -d '{}' http://tend.local/v1/rpc/devices.pair | python3 -c 'import json,sys;d=json.load(sys.stdin)["code"];print(d if isinstance(d,str) else d["code"])')); fi
  run $f $s tour9 PART=line "${P[@]}"
  run $f $s tour10 "FORK=Fork tour $n" VIDEO=1 VIDEO_NAME=$f-$s-11-fork
  run $f $s tour9 PART=revive VIDEO=1 VIDEO_NAME=$f-$s-11-revive
done
echo BATCH DONE
