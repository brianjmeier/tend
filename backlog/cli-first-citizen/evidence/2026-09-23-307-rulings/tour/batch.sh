#!/bin/bash
# Runs every remaining frame of the #307 tour, one after another.
SP=/tmp/claude-0/-home-user-tend/258f2b13-d5fd-5c27-b5f7-4b0a8b212946/scratchpad; cd $SP/t7
run() { # frame scheme tour [ENV=..]
  local frame=$1 scheme=$2 tour=$3; shift 3
  echo "=== $frame-$scheme $tour $*"
  env FRAME=$frame SCHEME=$scheme "$@" timeout 400 node drv7.mjs $SP/t7/out/$frame-$scheme $SP/t7/$tour.mjs 2>&1 | grep -v '^shot' | tail -12
}
run desktop dark tour7 WORKER_EXISTS=1
for fs in "phone light" "phone dark"; do
  set -- $fs; f=$1; s=$2
  run $f $s tour1
  case "$f-$s" in desktop-dark) T=Codex;; phone-light) T=OpenCode;; phone-dark) T=Pi;; esac
  run $f $s tour2 TARGET=$T VIDEO=1 VIDEO_NAME=$f-$s-04-switch
  run $f $s tour3
  run $f $s tour4
  if [ "$f-$s" = phone-dark ]; then run $f $s tour5 "MOVE=Move tour (phone)" VIDEO=1 VIDEO_NAME=phone-dark-07-move-then-revive
  else run $f $s tour5 "MOVE=Move tour (desktop)" MODE=look "DESK_NEW=Desk chat"; fi
  run $f $s tour6
  run $f $s tour7 WORKER_EXISTS=1
done
run desktop light tour5 "MOVE=Move tour (phone)" MODE=look "DESK_NEW=Desk chat"
echo BATCH DONE
