#!/bin/bash
set -euo pipefail
umask 077
[[ $# -ge 1 ]] || exit 2
log=$(mktemp "${TMPDIR:-/tmp}/tend-transient.XXXXXXXX")
trap 'rm -f "$log"' EXIT

# Shared runners meet throttled registries and mirrors caught mid-sync. Retry only those.
transient=(
  "Maven Central throttled a download=Could not (GET|HEAD) 'https://repo[.]maven[.]apache[.]org/maven2/[^']+'[.] Received status code 429 from server"
  "Docker Hub throttled this runner=auth[.]docker[.]io/token[^ ]*: 429 Too Many Requests"
  "Docker Hub throttled this runner=toomanyrequests: You have reached your (unauthenticated )?pull rate limit"
  "An Ubuntu mirror was mid-sync=File has unexpected size \([0-9]+ != [0-9]+\)[.] Mirror sync in progress[?]"
  "A package mirror served a file mid-sync=Hash Sum mismatch"
  "An Android SDK download arrived broken=An error occurred while preparing SDK package .*: Error reading Zip content"
)

for delay in 20 60 0; do
  if "$@" 2>&1 | tee "$log"; then exit 0; else status=${PIPESTATUS[0]}; fi
  cause=""
  for entry in "${transient[@]}"; do
    if grep -Eq "${entry#*=}" "$log"; then cause=${entry%%=*}; break; fi
  done
  if [[ $delay == 0 || -z $cause ]]; then exit "$status"; fi
  echo "$cause. Retrying in $delay seconds." >&2
  sleep "$delay"
done
