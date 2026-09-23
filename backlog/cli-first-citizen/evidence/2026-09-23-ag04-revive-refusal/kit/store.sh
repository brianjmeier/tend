#!/bin/bash
# Take the fake OpenCode's session entries out of its store (aside) or put them back (back).
source "$(dirname "$0")/env.sh"
S="$TEND_RUN/xdg/data/tend-fake-opencode"; A="$S-aside"
case "${1:?usage: store.sh <aside|back>}" in
  aside) mkdir -p "$A"; mv "$S"/ses_*.json "$A"/ ;;
  back) mv "$A"/ses_*.json "$S"/ ;;
  *) echo "usage: store.sh <aside|back>" >&2; exit 1 ;;
esac
ls "$S"
