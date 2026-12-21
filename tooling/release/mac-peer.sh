#!/bin/bash
set -euo pipefail
# Run after signing the inner Mac binaries, before sealing the app's resources.
app=${1:?}
: "${RUNNER_TEMP:?}"
build=$(jq -er .build .cache/tend/release/built.json)
export COPYFILE_DISABLE=1
for target in linux-x64 linux-arm64; do
  dir="$RUNNER_TEMP/$target"
  mkdir "$dir/native"
  tar -xzf "$dir/new/update.tar.gz" -C "$dir/native"
  diff -qr "$dir/new/Tend" "$dir/native/Tend"
done
bun tooling/release/native-peers.ts "$app" "$RUNNER_TEMP" "$build"
for target in linux-x64 linux-arm64; do
  dir="$RUNNER_TEMP/$target"
  tar -czf "$dir/native/update.tar.gz" -C "$dir/native" Tend
  [[ -s "$dir/native/update.tar.gz" ]] || exit 1
done
