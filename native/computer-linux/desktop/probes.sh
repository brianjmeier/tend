#!/bin/bash
# Opens probe apps on the running desktop: probes.sh gtk qt electron secret terminal. Each logs to /tmp/log.
set -eu
for one in "$@"; do
  case "$one" in
    terminal) set -- xterm -title Terminal -xrm 'XTerm*allowTitleOps: false' ;;
    *) set -- env "PROBE_LOG=/tmp/log/$one.jsonl" "PROBE_NAME=$one" "/opt/probes/$one/probe-$one" ;;
  esac
  [ "$one" = electron ] && set -- "$@" --no-sandbox --disable-gpu --ozone-platform-hint=auto --force-renderer-accessibility /opt/probes/electron/app
  nohup /desk/in.sh "$@" >"/tmp/log/$one.err" 2>&1 &
done
